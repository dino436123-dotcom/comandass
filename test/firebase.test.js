// Fluxo completo contra os emuladores do Firebase (Firestore e Authentication).
// Rode com: npm run test:firebase  (sem os emuladores, este arquivo é ignorado).
import assert from "node:assert/strict";
import test from "node:test";

const emulador = process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST;
const projeto = process.env.GCLOUD_PROJECT || "demo-comandass";
process.env.GCLOUD_PROJECT = projeto;

const origin = "https://comandass.example";
const senha = "senha-de-teste";

test("fluxo completo do salão no Firebase", {skip:!emulador && "emuladores do Firebase não estão rodando"}, async () => {
  await fetch("http://" + process.env.FIRESTORE_EMULATOR_HOST + "/emulator/v1/projects/" + projeto + "/databases/(default)/documents", {method:"DELETE"});
  await fetch("http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST + "/emulator/v1/projects/" + projeto + "/accounts", {method:"DELETE"});

  const {default:api} = await import("../server/comandass.js");
  const {firestore} = await import("../server/firebase.js");
  const {getAuth} = await import("firebase-admin/auth");
  const db = firestore();

  async function call(path, body, cookie, type = "application/json") {
    const headers = {Origin:origin, "Content-Type":type};
    if (cookie) headers.Cookie = cookie;
    const response = await api.fetch(new Request(origin + path, {method:"POST", headers,
      body:type === "application/json" ? JSON.stringify(body) : body}));
    return {status:response.status, body:await response.json(), cookie:response.headers.get("Set-Cookie")};
  }
  const ok = async (...args) => {
    const result = await call(...args);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body;
  };
  async function entrar(role, email) {
    const cadastro = await call("/api/cadastro", {email, password:senha});
    assert.equal(cadastro.status, 200, JSON.stringify(cadastro.body));
    const errada = await call("/api/login", {role, email, password:"senha-errada"});
    assert.equal(errada.body.code, "invalid_credentials");
    const login = await call("/api/login", {role, email, password:senha});
    assert.equal(login.status, 200, JSON.stringify(login.body));
    assert.match(login.cookie, /^__Host-comandass-[a-z]+=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Strict$/);
    return login.cookie.split(";")[0];
  }

  // O primeiro administrador é autorizado direto no banco, como no SQL Editor antes.
  await db.collection("autorizacoes").doc("admin@example.test").set({nome:"Admin", papel:"operador", loja:null});
  const admin = await entrar("operador", "admin@example.test");
  assert.equal((await call("/api/sessao", {role:"operador"}, admin)).body.role, "operador");

  await ok("/api/rpc", {role:"operador", acao:"salvar-loja", dados:{slug:"piloto", nome:"Restaurante piloto", mensalidade:"9900", vencimento:"10", editar:false}}, admin);
  assert.equal((await call("/api/rpc", {role:"operador", acao:"salvar-loja", dados:{slug:"piloto", nome:"Outra", mensalidade:"1", vencimento:"1"}}, admin)).body.message, "Esse identificador já existe.");
  await ok("/api/rpc", {role:"operador", acao:"autorizar-acesso", dados:{slug:"piloto", nome:"Gerente", email:"gerente@example.test", papel:"gerente"}}, admin);
  await ok("/api/rpc", {role:"operador", acao:"autorizar-acesso", dados:{slug:"piloto", nome:"Ana", email:"ana@example.test", papel:"funcionario"}}, admin);
  await ok("/api/rpc", {role:"operador", acao:"registrar-mensalidade", dados:{slug:"piloto", mes:"2026-12"}}, admin);
  const lojas = await ok("/api/rpc", {role:"operador", acao:"lojas", dados:{mes:"2026-12"}}, admin);
  assert.equal(lojas.lojas[0].pagamento.valor, 9900);
  assert.deepEqual(lojas.lojas[0].acessos.map(a => a.email), ["ana@example.test", "gerente@example.test"]);
  assert.equal((await call("/api/rpc", {role:"operador", acao:"estado"}, admin)).status, 403);

  const gerente = await entrar("gerente", "gerente@example.test");
  assert.equal((await call("/api/login", {role:"funcionario", email:"gerente@example.test", password:senha})).status, 403);
  await ok("/api/rpc", {role:"gerente", acao:"salvar-mesa", mesa:8}, gerente);
  assert.equal((await call("/api/rpc", {role:"gerente", acao:"salvar-mesa", mesa:8}, gerente)).body.message, "Essa mesa já está cadastrada.");

  const jpeg = new Uint8Array([255, 216, 255, 224, 1, 2, 3]);
  const enviada = await api.fetch(new Request(origin + "/api/foto", {method:"POST", body:jpeg,
    headers:{Origin:origin, "Content-Type":"image/jpeg", Cookie:gerente}}));
  const caminho = (await enviada.json()).foto;
  assert.match(caminho, /^storage:piloto\/[0-9a-f-]{36}\.jpg$/);
  const imagem = await api.fetch(new Request(origin + "/api/foto?f=" + encodeURIComponent(caminho.slice(8))));
  assert.equal(imagem.headers.get("Content-Type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await imagem.arrayBuffer()), jpeg);

  await ok("/api/rpc", {role:"gerente", acao:"salvar-produto", dados:{id:null, nome:"Suco de laranja", desc:"Copo de 300 ml", grupo:"Bebidas", preco:900, custo:300, fotos:[caminho], ativo:true}}, gerente);
  await ok("/api/rpc", {role:"gerente", acao:"salvar-produto", dados:{id:null, nome:"Batata", desc:"Porção", grupo:"Petiscos", preco:2400, custo:null, fotos:["fotos/batata.webp"], ativo:true}}, gerente);
  assert.equal((await call("/api/rpc", {role:"gerente", acao:"salvar-produto", dados:{id:null, nome:"X", desc:"Porção", grupo:"Petiscos", preco:1, fotos:[], ativo:true}}, gerente)).body.message, "Confira os campos do produto.");
  let estado = await ok("/api/rpc", {role:"gerente", acao:"estado"}, gerente);
  assert.deepEqual(estado.menu.map(item => item.nome), ["Suco de laranja", "Batata"]);
  assert.equal(estado.menu[0].custo, 300);
  const [suco, batata] = estado.menu;
  const mesa = estado.mesas[0];
  assert.equal(mesa.numero, 8);
  const qr = mesa.token;

  const garcom = await entrar("funcionario", "ana@example.test");
  const pedido = crypto.randomUUID();
  await ok("/api/rpc", {role:"funcionario", acao:"pedido", mesa:8, versao:1, dados:{id:pedido, itens:{[suco.id]:2, [batata.id]:1}, precos:{[suco.id]:900, [batata.id]:2400}}}, garcom);
  await ok("/api/rpc", {role:"funcionario", acao:"pedido", mesa:8, versao:1, dados:{id:pedido, itens:{[suco.id]:2}}}, garcom);
  estado = await ok("/api/rpc", {role:"funcionario", acao:"estado"}, garcom);
  assert.equal(estado.menu[0].custo, undefined);
  assert.equal(estado.mesas[0].comanda.pedidos.length, 1);
  assert.equal(estado.mesas[0].comanda.pedidos[0].origem, "Ana");
  assert.equal(estado.mesas[0].comanda.pedidos[0].itens[0].custo, undefined);
  assert.deepEqual(estado.historico, []);

  // Cliente pelo QR: vê a comanda sem origem nem custo, chama o garçom e pede a conta.
  let cliente = await ok("/api/rpc", {acao:"estado", qr});
  assert.equal(cliente.role, "cliente");
  assert.equal(cliente.mesas[0].token, undefined);
  assert.equal(cliente.mesas[0].comanda.pedidos[0].origem, undefined);
  assert.equal((await call("/api/rpc", {acao:"pedido", qr, versao:1, dados:{}})).status, 400);
  await ok("/api/rpc", {acao:"chamar", qr});
  estado = await ok("/api/rpc", {role:"funcionario", acao:"estado"}, garcom);
  assert.ok(estado.mesas[0].chamado);
  await ok("/api/rpc", {role:"funcionario", acao:"atender", mesa:8}, garcom);
  estado = await ok("/api/rpc", {role:"funcionario", acao:"estado"}, garcom);
  assert.equal(estado.mesas[0].chamado, null);

  assert.equal((await call("/api/rpc", {acao:"conta", qr, versao:1, dados:{metodo:"dinheiro", valor:"1000"}})).body.message, "O valor informado está abaixo da conta.");
  await ok("/api/rpc", {acao:"conta", qr, versao:1, dados:{metodo:"dinheiro", valor:"5000"}});
  assert.equal((await call("/api/rpc", {role:"gerente", acao:"fechar", mesa:8, versao:1, dados:{metodo:"dinheiro"}}, gerente)).body.message, "Marque os pedidos como prontos antes de encerrar.");
  assert.equal((await call("/api/rpc", {role:"funcionario", acao:"pronto", mesa:8, versao:1, dados:{id:pedido}}, garcom)).body.message, "Confirme o pedido antes de marcá-lo como pronto.");
  await ok("/api/rpc", {role:"funcionario", acao:"confirmar", mesa:8, versao:1, dados:{id:pedido, minutos:"15"}}, garcom);
  await ok("/api/rpc", {role:"funcionario", acao:"pronto", mesa:8, versao:1, dados:{id:pedido}}, garcom);
  assert.equal((await call("/api/rpc", {role:"funcionario", acao:"fechar", mesa:8, versao:1, dados:{metodo:"dinheiro"}}, garcom)).status, 403);
  await ok("/api/rpc", {role:"gerente", acao:"fechar", mesa:8, versao:1, dados:{metodo:"dinheiro"}}, gerente);

  estado = await ok("/api/rpc", {role:"gerente", acao:"estado"}, gerente);
  assert.equal(estado.mesas[0].comanda, null);
  assert.equal(estado.mesas[0].versao, 2);
  assert.equal(estado.historico[0].total, 4200);
  assert.equal(estado.historico[0].pagamento, "dinheiro");
  assert.equal((await call("/api/rpc", {role:"funcionario", acao:"pedido", mesa:8, versao:1, dados:{id:crypto.randomUUID(), itens:{[suco.id]:1}}}, garcom)).body.message, "A comanda mudou. Confira a mesa antes de continuar.");

  // Mesa desativada some do QR e volta com o mesmo QR.
  await ok("/api/rpc", {role:"gerente", acao:"alternar-mesa", mesa:8, versao:2}, gerente);
  assert.equal((await call("/api/rpc", {acao:"estado", qr})).status, 400);
  await ok("/api/rpc", {role:"gerente", acao:"alternar-mesa", mesa:8, versao:3}, gerente);
  cliente = await ok("/api/rpc", {acao:"estado", qr});
  assert.equal(cliente.mesas[0].comanda, null);

  await ok("/api/rpc", {role:"gerente", acao:"excluir-produto", dados:{id:batata.id}}, gerente);
  assert.equal((await ok("/api/rpc", {role:"gerente", acao:"estado"}, gerente)).menu.length, 1);

  // Outra conta com o e-mail de um acesso já usado não entra.
  await getAuth().deleteUser((await getAuth().getUserByEmail("ana@example.test")).uid);
  assert.equal((await call("/api/cadastro", {email:"ana@example.test", password:senha})).status, 200);
  assert.equal((await call("/api/login", {role:"funcionario", email:"ana@example.test", password:senha})).status, 403);

  // Sair revoga a sessão no servidor.
  const saida = await call("/api/sair", {role:"gerente"}, gerente);
  assert.match(saida.cookie, /Max-Age=0/);
  assert.equal((await call("/api/sessao", {role:"gerente"}, gerente)).status, 401);
  const gerente2 = (await call("/api/login", {role:"gerente", email:"gerente@example.test", password:senha})).cookie.split(";")[0];
  // Remover a autorização corta o acesso mesmo com sessão aberta.
  await db.collection("autorizacoes").doc("gerente@example.test").delete();
  assert.equal((await call("/api/sessao", {role:"gerente"}, gerente2)).status, 403);
});
