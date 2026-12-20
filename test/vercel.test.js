import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import cadastro from "../api/cadastro.js";
import foto from "../api/foto.js";
import login from "../api/login.js";
import rpc from "../api/rpc.js";
import sair from "../api/sair.js";
import sessao from "../api/sessao.js";
import vercel from "../vercel.json" with { type: "json" };

const endpoints = {"/api/cadastro":cadastro, "/api/foto":foto, "/api/login":login, "/api/rpc":rpc, "/api/sair":sair, "/api/sessao":sessao};

const origin = "https://comandass.example";
const qr = "e9eb7c56-507e-4366-90ab-a1d34774c94b";
const credentials = {role:"operador",email:"staff@example.test",password:"sample-only"};

function post(path, body, cookie, requestOrigin = origin) {
  const headers = {Origin:requestOrigin, "Content-Type":"application/json"};
  if (cookie) headers.Cookie = cookie;
  return endpoints[path].fetch(new Request(origin + path, {method:"POST",headers,body:JSON.stringify(body)}));
}

test("a configuração do site público protege a página e inclui os recursos do PWA", async () => {
  const headers = Object.fromEntries(vercel.headers[0].headers.map(({key,value}) => [key,value]));
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.equal(headers["Referrer-Policy"], "no-referrer");
  assert.doesNotMatch(headers["Content-Security-Policy"], /supabase/);
  const publicDir = new URL("../" + vercel.outputDirectory + "/", import.meta.url);
  assert.match(await readFile(new URL("index.html", publicDir), "utf8"), /COMANDASS/);
  for (const name of ["manifest.webmanifest", "gerente.webmanifest", "funcionario.webmanifest"]) {
    const manifest = JSON.parse(await readFile(new URL(name, publicDir), "utf8"));
    for (const {src} of manifest.icons) assert.ok((await readFile(new URL(src, publicDir))).length);
  }
  assert.match(await readFile(new URL("sw.js", publicDir), "utf8"), /addEventListener/);
});

test("ações sem sessão ou de outra origem são recusadas", async () => {
  const otherOrigin=await post("/api/login",credentials,null,"https://outra.example");
  assert.equal(otherOrigin.status,403);
  const noCookie=await post("/api/rpc",{role:"operador",acao:"lojas"});
  assert.equal(noCookie.status,401);
});

test("cadastro envia os dados ao Firebase Authentication e recusa redirecionamentos", async t => {
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, /^https:\/\/identitytoolkit\.googleapis\.com\/v1\/accounts:signUp\?key=/);
    assert.equal(options.redirect, "manual");
    assert.deepEqual(JSON.parse(options.body), {email:credentials.email,password:credentials.password,returnSecureToken:true});
    return new Response(null, {status:307, headers:{Location:"https://outra.example"}});
  });
  const response = await post("/api/cadastro", credentials);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("Location"), null);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("senha errada vira mensagem em português sem criar sessão", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({error:{message:"INVALID_LOGIN_CREDENTIALS"}}, {status:400}));
  const response = await post("/api/login", credentials);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "invalid_credentials");
  assert.equal(response.headers.get("Set-Cookie"), null);
});

test("cookies antigos do Supabase não abrem sessão", async () => {
  const response = await post("/api/sessao", {role:"operador"}, "__Host-comandass-operador=eyJ.antigo.token~refresh");
  assert.equal(response.status, 401);
});

test("pelo QR o cliente não envia pedidos", async t => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  const order = await post("/api/rpc", {acao:"pedido",qr,versao:1,dados:{itens:{suco:1}}});
  assert.equal(order.status, 400);
  const forbidden = await post("/api/rpc", {role:"operador",acao:"lojas",qr});
  assert.equal(forbidden.status, 400);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("fotos só são servidas com caminho válido", async () => {
  const response = await endpoints["/api/foto"].fetch(new Request(origin + "/api/foto?f=../segredo"));
  assert.equal(response.status, 404);
});
