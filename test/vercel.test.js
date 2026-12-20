import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import cadastro from "../api/cadastro.js";
import login from "../api/login.js";
import rpc from "../api/rpc.js";
import sair from "../api/sair.js";
import sessao from "../api/sessao.js";
import vercel from "../vercel.json" with { type: "json" };

const endpoints = {"/api/cadastro":cadastro, "/api/login":login, "/api/rpc":rpc, "/api/sair":sair, "/api/sessao":sessao};

const origin = "https://comandass.example";
const qr = "e9eb7c56-507e-4366-90ab-a1d34774c94b";
const accessToken = "mock." + Buffer.from(JSON.stringify({ exp:Math.floor(Date.now()/1000) + 3600 })).toString("base64url") + ".mock";
const refreshToken = "mock-refresh";
const credentials = {role:"operador",email:"staff@example.test",password:"sample-only"};
const profile = {role:"operador",nome:"Operador de teste",loja:null};

function post(path, body, cookie, requestOrigin = origin) {
  const headers = {Origin:requestOrigin, "Content-Type":"application/json"};
  if (cookie) headers.Cookie = cookie;
  return endpoints[path].fetch(new Request(origin + path, {method:"POST",headers,body:JSON.stringify(body)}));
}

test("a configuração do site público protege a página e inclui os recursos do PWA", async () => {
  const headers = Object.fromEntries(vercel.headers[0].headers.map(({key,value}) => [key,value]));
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.equal(headers["Referrer-Policy"], "no-referrer");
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

test("cadastro envia os dados ao Supabase e recusa redirecionamentos", async t => {
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, /\/auth\/v1\/signup$/);
    assert.equal(options.redirect, "manual");
    assert.deepEqual(JSON.parse(options.body), {email:credentials.email,password:credentials.password});
    return new Response(null, {status:307, headers:{Location:"https://outra.example"}});
  });
  const response = await post("/api/cadastro", credentials);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("Location"), null);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("login, restauração e saída usam um cookie protegido", async t => {
  t.mock.method(globalThis,"fetch", async (url, {headers}) => {
    if (url.endsWith("grant_type=password")) return Response.json({access_token:accessToken,refresh_token:refreshToken});
    assert.equal(headers.Authorization,"Bearer "+accessToken);
    if (url.endsWith("scope=local")) return new Response(null,{status:204});
    return Response.json(profile);
  });
  const login=await post("/api/login",credentials);
  assert.equal(login.status,200);
  assert.deepEqual(await login.json(),profile);
  const encoded=login.headers.get("Set-Cookie");
  const cookie=encoded.split(";")[0];
  assert.match(encoded,/^__Host-comandass-operador=/);
  assert.match(encoded,/Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Strict$/);
  assert.equal(login.headers.get("Cache-Control"),"no-store");
  const session=await post("/api/sessao",{role:"operador"},cookie);
  assert.deepEqual(await session.json(),profile);
  const logout=await post("/api/sair",{role:"operador"},cookie);
  assert.match(logout.headers.get("Set-Cookie"),/Max-Age=0/);
});

test("o QR público não encaminha credencial da equipe", async t => {
  t.mock.method(globalThis,"fetch", async (_url, {headers,body}) => {
    assert.equal(headers.Authorization,undefined);
    assert.deepEqual(JSON.parse(body),{acao:"estado",qr});
    return Response.json({role:"cliente"});
  });
  const response=await post("/api/rpc",{role:"operador",acao:"estado",qr},
    "__Host-comandass-operador="+accessToken+"~"+refreshToken);
  assert.deepEqual(await response.json(),{role:"cliente"});
  const forbidden=await post("/api/rpc",{role:"operador",acao:"lojas",qr});
  assert.equal(forbidden.status,400);
});

test("o login recusa papel diferente do perfil do banco", async t => {
  t.mock.method(globalThis,"fetch", async url => {
    if (url.endsWith("grant_type=password")) return Response.json({access_token:accessToken,refresh_token:refreshToken});
    if (url.endsWith("scope=local")) return new Response(null,{status:204});
    return Response.json({...profile,role:"funcionario"});
  });
  const response=await post("/api/login",credentials);
  assert.equal(response.status,403);
  assert.equal(response.headers.get("Set-Cookie"),null);
});

test("a renovação retorna apenas o perfil e atualiza o cookie", async t => {
  t.mock.method(globalThis,"fetch", async url => {
    if (url.endsWith("grant_type=refresh_token")) return Response.json({access_token:accessToken,refresh_token:refreshToken});
    return Response.json(profile);
  });
  const response=await post("/api/sessao",{role:"operador"},"__Host-comandass-operador=expired.mock.token~old");
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),profile);
  assert.match(response.headers.get("Set-Cookie"),/^__Host-comandass-operador=/);
});

test("pelo QR o cliente chama o garçom, mas não envia pedidos", async t => {
  const sent=[];
  t.mock.method(globalThis,"fetch", async (_url, {body}) => {
    sent.push(JSON.parse(body));
    return Response.json({ok:true});
  });
  const call=await post("/api/rpc",{acao:"chamar",qr});
  assert.equal(call.status,200);
  assert.deepEqual(sent,[{acao:"chamar",qr}]);
  const order=await post("/api/rpc",{acao:"pedido",qr,versao:1,dados:{itens:{suco:1}}});
  assert.equal(order.status,400);
  assert.equal(sent.length,1);
});
