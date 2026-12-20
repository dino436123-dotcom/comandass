// Regras do salão, portadas de supabase/mesa8.sql (mesa8_privado.dispatch) e das
// migrações (verificar_acesso, chamar garçom). Toda leitura e escrita passa por aqui,
// no servidor; o Firestore fica fechado para o navegador (regras "allow false").
//
// Estrutura no Firestore:
//   autorizacoes/{email}            {nome, papel, loja|null}
//   lojas/{slug}                    {nome, mensalidade, vencimento}
//   lojas/{slug}/mensalidades/{AAAA-MM} {pago_em, valor}
//   lojas/{slug}/mesas/{numero}     {numero, token, versao, comanda, ativa, chamado}
//   lojas/{slug}/cardapio/{id}      {nome, descricao, grupo, preco, custo, fotos, ordem, ativo, excluido}
//   lojas/{slug}/historico/{id}     {mesa, fechamento, comanda}
//   lojas/{slug}/envios/{pedido}    {mesa}
//   qr/{token}                      {loja, numero}
import { randomUUID } from "node:crypto";

export class Falha extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const negado = message => new Falha(message, 403, "42501");
const slugRe = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const mesRe = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const metodos = new Set(["pix", "credito", "debito", "dinheiro"]);

// Equivalente a dados->>'campo' do Postgres: texto do valor JSON, ou null.
function texto(valor) {
  if (valor === undefined || valor === null) return null;
  return typeof valor === "object" ? JSON.stringify(valor) : String(valor);
}
const tamanho = valor => [...(texto(valor) ?? "").trim()].length;
const aparado = valor => (texto(valor) ?? "").trim();
const ehObjeto = valor => valor !== null && typeof valor === "object" && !Array.isArray(valor);

function inteiro(valor) {
  if (valor === undefined || valor === null) return null;
  if (Number.isInteger(valor)) return valor;
  if (typeof valor === "string" && /^-?[0-9]{1,9}$/.test(valor)) return Number(valor);
  throw new Falha("Dados inválidos.");
}

export const total = pedidos => (pedidos ?? []).reduce((soma, pedido) =>
  soma + (pedido.itens ?? []).reduce((parcial, item) => parcial + item.preco * item.qtd, 0), 0);

function visaoMesa(mesa, papel) {
  let comanda = mesa.comanda ?? null;
  if (comanda && papel !== "gerente") {
    comanda = {...comanda, pedidos:(comanda.pedidos ?? []).map(pedido => {
      const {origem, ...resto} = pedido;
      const base = papel === "cliente" ? resto : pedido;
      return {...base, itens:(pedido.itens ?? []).map(({custo, ...item}) => item)};
    })};
  }
  const visao = {numero:mesa.numero, versao:mesa.versao, ativa:mesa.ativa, comanda, chamado:mesa.chamado ?? null};
  if (papel !== "cliente") visao.token = mesa.token;
  return visao;
}

function fotoValida(foto, loja) {
  if (typeof foto !== "string") return false;
  if (/^fotos\/[a-z0-9-]+\.webp$/.test(foto)) return true;
  const partes = foto.split("/");
  return partes.length === 2 && partes[0] === "storage:" + loja && /^[0-9a-f-]{36}\.jpg$/.test(partes[1]);
}

export function criarRegras(db) {
  const loja = slug => db.collection("lojas").doc(slug);
  const mesaRef = (slug, numero) => loja(slug).collection("mesas").doc(String(numero));

  async function acessoDe(email, uid) {
    if (!email) return null;
    const doc = await db.collection("autorizacoes").doc(email.toLowerCase()).get();
    if (!doc.exists) return null;
    const {nome, papel, loja:slug = null, uid:dono} = doc.data();
    if (dono && dono !== uid) return null;
    return {email:doc.id, nome, papel, loja:slug ?? null};
  }

  async function nomeDaLoja(slug) {
    if (!slug) return null;
    const doc = await loja(slug).get();
    return doc.exists ? doc.data().nome : null;
  }

  async function operador(acao, dados, perfil) {
    const agora = new Date().toISOString();
    if (acao === "lojas") {
      if (!mesRe.test(texto(dados.mes) ?? "")) throw new Falha("Escolha um mês válido.");
      const [lojas, acessos] = await Promise.all([db.collection("lojas").get(), db.collection("autorizacoes").get()]);
      const pagamentos = lojas.empty ? [] : await db.getAll(...lojas.docs.map(doc => doc.ref.collection("mensalidades").doc(dados.mes)));
      const lista = lojas.docs.map((doc, i) => {
        const {nome, mensalidade, vencimento} = doc.data();
        const pago = pagamentos[i];
        return {slug:doc.id, nome, mensalidade, vencimento,
          pagamento:pago.exists ? {pago_em:pago.data().pago_em, valor:pago.data().valor} : null,
          acessos:acessos.docs.filter(a => a.data().loja === doc.id).map(a => ({email:a.id, nome:a.data().nome, papel:a.data().papel}))
            .sort((a, b) => a.email < b.email ? -1 : 1)};
      }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
      return {role:perfil.papel, nome:perfil.nome, lojas:lista};
    }

    const slug = texto(dados.slug);
    if (!slugRe.test(slug ?? "")) throw new Falha("Informe um identificador válido para a loja.");
    if (acao === "salvar-loja") {
      if (tamanho(dados.nome) < 2 || tamanho(dados.nome) > 100
        || !/^(0|[1-9][0-9]{0,7})$/.test(texto(dados.mensalidade) ?? "")
        || !/^([1-9]|[12][0-9]|3[01])$/.test(texto(dados.vencimento) ?? "")) {
        throw new Falha("Confira o nome, a mensalidade e o dia de vencimento.");
      }
      const valores = {nome:aparado(dados.nome), mensalidade:Number(texto(dados.mensalidade)), vencimento:Number(texto(dados.vencimento))};
      if (texto(dados.editar) === "true") {
        await loja(slug).update(valores).catch(erro => {
          if (erro.code === 5) throw new Falha("Loja não encontrada.");
          throw erro;
        });
      } else {
        await loja(slug).create(valores).catch(erro => {
          if (erro.code === 6) throw new Falha("Esse identificador já existe.");
          throw erro;
        });
      }
      return {ok:true};
    }

    const registro = await loja(slug).get();
    if (!registro.exists) throw new Falha("Loja não encontrada.");
    if (acao === "autorizar-acesso") {
      const email = texto(dados.email) ?? "";
      if (!["gerente", "funcionario"].includes(texto(dados.papel)) || tamanho(dados.nome) < 2 || tamanho(dados.nome) > 80
        || !/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(email) || email.length > 254) {
        throw new Falha("Confira o nome, e-mail e perfil.");
      }
      await db.collection("autorizacoes").doc(email.trim().toLowerCase())
        .create({nome:aparado(dados.nome), papel:dados.papel, loja:slug})
        .catch(erro => {
          if (erro.code === 6) throw new Falha("Este e-mail já tem um acesso cadastrado.");
          throw erro;
        });
      return {ok:true};
    }

    if (!mesRe.test(texto(dados.mes) ?? "")) throw new Falha("Escolha um mês válido.");
    const pagamento = loja(slug).collection("mensalidades").doc(dados.mes);
    if (acao === "reabrir-mensalidade") await pagamento.delete();
    else await pagamento.create({pago_em:agora, valor:registro.data().mensalidade}).catch(erro => {
      if (erro.code !== 6) throw erro;
    });
    return {ok:true};
  }

  async function estado(papel, perfil, slug, lojaNome, alvo) {
    const [cardapio, mesas, historico] = await Promise.all([
      loja(slug).collection("cardapio").get(),
      papel === "cliente" ? null : loja(slug).collection("mesas").get(),
      papel === "gerente"
        ? loja(slug).collection("historico").where("fechamento", ">=", new Date(Date.now() - 90 * 86400000).toISOString())
          .orderBy("fechamento", "desc").get()
        : null
    ]);
    const menu = cardapio.docs.map(doc => ({id:doc.id, ...doc.data()}))
      .filter(item => !item.excluido && (item.ativo || papel === "gerente"))
      .sort((a, b) => a.ordem - b.ordem)
      .map(item => {
        const visao = {id:item.id, nome:item.nome, desc:item.descricao, grupo:item.grupo, preco:item.preco, fotos:item.fotos ?? [], ativo:item.ativo};
        if (papel === "gerente") visao.custo = item.custo ?? null;
        return visao;
      });
    if (papel === "cliente") {
      return {role:papel, loja:slug, loja_nome:lojaNome, menu, mesas:[visaoMesa(alvo, papel)], historico:[]};
    }
    return {role:papel, nome:perfil.nome, loja:slug, loja_nome:lojaNome, menu,
      mesas:mesas.docs.map(doc => doc.data()).filter(mesa => mesa.ativa || papel === "gerente")
        .sort((a, b) => a.numero - b.numero).map(mesa => visaoMesa(mesa, papel)),
      historico:historico ? historico.docs.map(doc => doc.data().comanda) : []};
  }

  async function produto(acao, dados, slug) {
    const cardapio = loja(slug).collection("cardapio");
    const idValido = id => typeof id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(id);
    if (acao === "excluir-produto") {
      if (!idValido(texto(dados.id))) throw new Falha("Produto não encontrado.");
      await db.runTransaction(async tx => {
        const ref = cardapio.doc(texto(dados.id));
        const doc = await tx.get(ref);
        if (!doc.exists || doc.data().excluido) throw new Falha("Produto não encontrado.");
        tx.update(ref, {excluido:true, ativo:false});
      });
      return {ok:true};
    }
    const custo = texto(dados.custo);
    if (tamanho(dados.nome) < 2 || tamanho(dados.nome) > 80
      || tamanho(dados.grupo) < 2 || tamanho(dados.grupo) > 40
      || tamanho(dados.desc) < 2 || tamanho(dados.desc) > 220
      || !/^[1-9][0-9]{0,7}$/.test(texto(dados.preco) ?? "")
      || typeof dados.ativo !== "boolean"
      || (custo !== null && !/^(0|[1-9][0-9]{0,7})$/.test(custo))
      || !Array.isArray(dados.fotos)) {
      throw new Falha("Confira os campos do produto.");
    }
    if (dados.fotos.length > 4 || dados.fotos.some(foto => !fotoValida(foto, slug))) {
      throw new Falha("Confira as fotos do produto.");
    }
    const valores = {nome:aparado(dados.nome), descricao:aparado(dados.desc), grupo:aparado(dados.grupo),
      preco:Number(texto(dados.preco)), custo:custo === null ? null : Number(custo), fotos:dados.fotos, ativo:dados.ativo};
    const id = texto(dados.id);
    if (id === null) {
      await cardapio.doc(randomUUID()).create({...valores, ordem:Date.now(), excluido:false});
    } else {
      if (!idValido(id)) throw new Falha("Produto não encontrado.");
      await db.runTransaction(async tx => {
        const ref = cardapio.doc(id);
        const doc = await tx.get(ref);
        if (!doc.exists || doc.data().excluido) throw new Falha("Produto não encontrado.");
        tx.update(ref, valores);
      });
    }
    return {ok:true};
  }

  // Ações sobre a comanda de uma mesa, numa transação (como o "for update" do SQL).
  async function comanda(acao, {mesa, qr, versao, dados}, papel, perfil, slug) {
    const agora = new Date().toISOString();
    return db.runTransaction(async tx => {
      let ref;
      if (papel === "cliente") {
        const indice = await tx.get(db.collection("qr").doc(qr));
        if (!indice.exists || indice.data().loja !== slug) throw new Falha("Mesa não encontrada.");
        ref = mesaRef(slug, indice.data().numero);
      } else {
        if (mesa === null) throw new Falha("Mesa não encontrada.");
        ref = mesaRef(slug, mesa);
      }
      const doc = await tx.get(ref);
      const alvo = doc.exists ? doc.data() : null;
      if (!alvo || !alvo.ativa || (papel === "cliente" && alvo.token !== qr)) throw new Falha("Mesa não encontrada.");
      let conta = alvo.comanda ?? null;

      let idPedido;
      let envio;
      if (["pedido", "confirmar", "pronto"].includes(acao)) {
        idPedido = texto(dados.id) ?? "";
        if (!uuidRe.test(idPedido)) throw new Falha("Identificador de pedido inválido.");
        if (acao === "pedido") {
          envio = loja(slug).collection("envios").doc(idPedido);
          const anterior = await tx.get(envio);
          if (anterior.exists) {
            if (anterior.data().mesa === alvo.numero) return {ok:true};
            throw new Falha("Identificador de pedido inválido.");
          }
        }
      }

      if (alvo.versao !== versao) throw new Falha("A comanda mudou. Confira a mesa antes de continuar.");

      if (acao === "pedido") {
        if (conta && ehObjeto(conta.conta)) throw new Falha("A mesa pediu a conta. Procure a equipe para adicionar itens.");
        if (!ehObjeto(dados.itens)) throw new Falha("Selecione os itens do pedido.");
        const pedidos = Object.entries(dados.itens);
        if (pedidos.length < 1 || pedidos.length > 25 || pedidos.some(([, qtd]) => !/^([1-9]|1[0-5])$/.test(texto(qtd) ?? ""))) {
          throw new Falha("Confira os itens e as quantidades do pedido.");
        }
        const ids = pedidos.map(([id]) => id);
        if (ids.some(id => !/^[A-Za-z0-9-]{1,64}$/.test(id))) throw new Falha("Item indisponível no cardápio.");
        const produtos = await tx.getAll(...ids.map(id => loja(slug).collection("cardapio").doc(id)));
        const itens = produtos.filter(p => p.exists && p.data().ativo && !p.data().excluido)
          .map(p => ({ordem:p.data().ordem, item:{id:p.id, nome:p.data().nome, preco:p.data().preco,
            custo:p.data().custo ?? null, qtd:Number(texto(dados.itens[p.id]))}}))
          .sort((a, b) => a.ordem - b.ordem).map(({item}) => item);
        if (itens.length !== pedidos.length) throw new Falha("Item indisponível no cardápio.");
        if ("precos" in dados && itens.some(item => !ehObjeto(dados.precos) || dados.precos[item.id] !== item.preco)) {
          throw new Falha("O preço do cardápio mudou. Confira o carrinho e envie novamente.");
        }
        conta ??= {id:randomUUID(), abertura:agora, conta:null, pedidos:[]};
        if (conta.pedidos.length >= 100) throw new Falha("Limite de pedidos desta comanda atingido.");
        const pedido = {id:idPedido, origem:perfil?.nome ?? "Cliente pelo QR", criado:agora, status:"novo", itens};
        tx.create(envio, {mesa:alvo.numero});
        tx.update(ref, {comanda:{...conta, pedidos:[...conta.pedidos, pedido]}});
      } else if (acao === "conta") {
        if (!conta) throw new Falha("A mesa ainda está sem pedidos.");
        if (ehObjeto(conta.conta)) return {ok:true};
        const metodo = texto(dados.metodo);
        if (!metodos.has(metodo)) throw new Falha("Escolha uma forma de pagamento.");
        let valor = null;
        if (metodo === "dinheiro") {
          if (!/^[1-9][0-9]{0,8}$/.test(texto(dados.valor) ?? "")) throw new Falha("Informe o valor entregue em dinheiro.");
          valor = Number(texto(dados.valor));
          if (valor < total(conta.pedidos)) throw new Falha("O valor informado está abaixo da conta.");
        }
        tx.update(ref, {comanda:{...conta, conta:{metodo, valor, horario:agora}}});
      } else if (["confirmar", "pronto"].includes(acao) && ["funcionario", "gerente"].includes(papel)) {
        const idx = (conta?.pedidos ?? []).findIndex(pedido => pedido.id === idPedido);
        if (idx < 0) throw new Falha("Pedido fora da comanda atual.");
        let pedido = conta.pedidos[idx];
        if (acao === "confirmar") {
          if (pedido.status !== "novo") return {ok:true};
          const minutos = texto(dados.minutos) ?? "";
          if (!/^[1-9][0-9]{0,2}$/.test(minutos) || Number(minutos) > 180) throw new Falha("Informe entre 1 e 180 minutos.");
          pedido = {...pedido, status:"preparo", minutos:Number(minutos), confirmado:agora};
        } else {
          if (pedido.status === "novo") throw new Falha("Confirme o pedido antes de marcá-lo como pronto.");
          if (pedido.status === "pronto") return {ok:true};
          pedido = {...pedido, status:"pronto", pronto:agora};
        }
        const pedidos = [...conta.pedidos];
        pedidos[idx] = pedido;
        tx.update(ref, {comanda:{...conta, pedidos}});
      } else if (acao === "fechar" && papel === "gerente") {
        const metodo = texto(dados.metodo);
        if (!conta || !ehObjeto(conta.conta) || !metodos.has(metodo)) throw new Falha("Solicite a conta e confira a forma de pagamento.");
        if (conta.pedidos.some(pedido => pedido.status !== "pronto")) throw new Falha("Marque os pedidos como prontos antes de encerrar.");
        tx.create(loja(slug).collection("historico").doc(conta.id), {mesa:alvo.numero, fechamento:agora,
          comanda:{...conta, mesa:alvo.numero, total:total(conta.pedidos), pagamento:metodo, fechamento:agora}});
        tx.update(ref, {comanda:null, versao:alvo.versao + 1, chamado:null});
      } else {
        throw negado("Seu perfil não tem permissão para essa ação.");
      }
      return {ok:true};
    });
  }

  // Corresponde a public.mesa8_api: valida o acesso e executa a ação.
  // sessao é {email} da equipe, ou null para o cliente pelo QR.
  async function executar(params, sessao) {
    const acao = texto(params.acao) ?? "";
    const qr = texto(params.qr);
    const lojaPedida = texto(params.loja);
    const mesa = inteiro(params.mesa);
    const versao = inteiro(params.versao);
    const dados = ehObjeto(params.dados) ? params.dados : {};

    let perfil = null;
    let papel;
    let slug;
    let alvo = null;
    if (qr === null) {
      perfil = await acessoDe(sessao?.email, sessao?.uid);
      if (!perfil) throw negado("Sessão ou acesso à loja inválido. Entre novamente.");
      if (perfil.papel !== "operador" && lojaPedida !== null && lojaPedida !== perfil.loja) {
        throw negado("Esta conta pertence a outra loja.");
      }
      papel = perfil.papel;
      slug = perfil.loja;
    } else {
      if (!uuidRe.test(qr)) throw new Falha("QR Code inválido.");
      if (acao === "pedido") throw negado('Os pedidos são feitos pelo garçom. Toque em "Chamar garçom".');
      if (!["estado", "conta", "chamar"].includes(acao)) throw negado("Ação indisponível para o cliente.");
      const indice = await db.collection("qr").doc(qr).get();
      if (indice.exists) {
        const doc = await mesaRef(indice.data().loja, indice.data().numero).get();
        if (doc.exists && doc.data().ativa && doc.data().token === qr) alvo = doc.data();
      }
      if (!alvo || (lojaPedida !== null && indice.data().loja !== lojaPedida)) throw new Falha("Mesa indisponível ou QR Code inválido.");
      papel = "cliente";
      slug = indice.data().loja;
      if (acao === "chamar") {
        await db.runTransaction(async tx => {
          const ref = mesaRef(slug, alvo.numero);
          const atual = await tx.get(ref);
          if (!atual.exists || !atual.data().ativa) throw new Falha("Mesa indisponível ou QR Code inválido.");
          if (!atual.data().chamado) tx.update(ref, {chamado:new Date().toISOString()});
        });
        return {ok:true};
      }
    }

    if (papel !== "cliente" && acao === "atender") {
      if (!["funcionario", "gerente"].includes(papel)) throw negado("Seu perfil não tem permissão para essa ação.");
      if (mesa === null) throw new Falha("Mesa não encontrada.");
      await mesaRef(slug, mesa).update({chamado:null}).catch(erro => {
        if (erro.code === 5) throw new Falha("Mesa não encontrada.");
        throw erro;
      });
      return {ok:true};
    }

    const lojaNome = await nomeDaLoja(slug);
    if (acao === "perfil") return {role:papel, nome:perfil?.nome ?? null, loja:slug ?? null, loja_nome:lojaNome};

    if (["lojas", "salvar-loja", "autorizar-acesso", "registrar-mensalidade", "reabrir-mensalidade"].includes(acao)) {
      if (papel !== "operador") throw negado("Ação exclusiva do administrador.");
      return operador(acao, dados, perfil);
    }
    if (papel === "operador") throw negado("Use o painel de controle das lojas.");

    if (acao === "salvar-mesa" || acao === "alternar-mesa") {
      if (papel !== "gerente") throw negado("Ação exclusiva do gerente.");
      if (mesa === null || mesa < 1 || mesa > 999) throw new Falha("Informe o número da mesa de 1 a 999.");
      const ref = mesaRef(slug, mesa);
      await db.runTransaction(async tx => {
        const doc = await tx.get(ref);
        if (acao === "salvar-mesa") {
          if (doc.exists) throw new Falha("Essa mesa já está cadastrada.");
          const token = randomUUID();
          tx.create(ref, {numero:mesa, token, versao:1, comanda:null, ativa:true, chamado:null});
          tx.create(db.collection("qr").doc(token), {loja:slug, numero:mesa});
        } else {
          const atual = doc.exists ? doc.data() : null;
          if (!atual || atual.comanda || atual.versao !== versao) throw new Falha("A mesa mudou ou ainda tem comanda aberta.");
          tx.update(ref, {ativa:!atual.ativa, versao:atual.versao + 1});
        }
      });
      return {ok:true};
    }

    if (acao === "salvar-produto" || acao === "excluir-produto") {
      if (papel !== "gerente") throw negado("Somente o gerente pode editar o cardápio.");
      return produto(acao, dados, slug);
    }

    if (acao === "estado") return estado(papel, perfil, slug, lojaNome, alvo);

    return comanda(acao, {mesa, qr, versao, dados}, papel, perfil, slug);
  }

  return {executar, acessoDe};
}
