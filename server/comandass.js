import { createHash, randomBytes } from "node:crypto";
import projeto from "./project.json" with { type: "json" };
import { firestore } from "./firebase.js";
import { Falha, criarRegras } from "./regras.js";

const roles = new Set(["operador", "gerente", "funcionario"]);
const qrActions = new Set(["estado", "chamar", "conta"]);
const qrPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const photoPattern = /^([a-z0-9][a-z0-9-]{1,38}[a-z0-9])\/([0-9a-f-]{36})\.jpg$/;
const cookieAge = 7 * 24 * 60 * 60;
const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; worker-src 'self'; "
    + "manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY"
};

class Problem extends Falha {}

function json(body, status = 200, cookie) {
  const response = Response.json(body, { status, headers });
  if (cookie) response.headers.set("Set-Cookie", cookie);
  return response;
}

// Sessões da equipe: o cookie guarda um segredo aleatório; o Firestore guarda só o hash.
const cookieName = role => "__Host-comandass-" + role;
const cookieHeader = (role, token) => cookieName(role) + "=" + (token || "") + "; Path=/; Max-Age="
  + (token ? cookieAge : 0) + "; HttpOnly; Secure; SameSite=Strict";
const sessionRef = token => firestore().collection("sessoes").doc(createHash("sha256").update(token).digest("hex"));

function readCookie(request, role) {
  const prefix = cookieName(role) + "=";
  const cookie = (request.headers.get("Cookie") || "").split(/; */).find(part => part.startsWith(prefix));
  const token = cookie?.slice(prefix.length) || "";
  return tokenPattern.test(token) ? token : null;
}

const expired = () => new Problem("Entre novamente para continuar.", 401, "session_expired");
async function sessionFor(request, role) {
  const token = readCookie(request, role);
  if (!token) throw expired();
  const ref = sessionRef(token);
  const doc = await ref.get();
  const data = doc.exists ? doc.data() : null;
  if (!data || data.papel !== role || data.expira.toMillis() <= Date.now()) {
    if (data) await ref.delete().catch(() => {});
    throw expired();
  }
  // Renova a sessão em uso, como o refresh token fazia no Supabase.
  if (data.expira.toMillis() - Date.now() < (cookieAge - 86400) * 1000) {
    await ref.update({expira:new Date(Date.now() + cookieAge * 1000)});
    return {email:data.email, uid:data.uid, ref, cookie:cookieHeader(role, token)};
  }
  return {email:data.email, uid:data.uid, ref};
}

async function startSession(role, user) {
  const token = randomBytes(32).toString("base64url");
  await sessionRef(token).create({uid:user.localId, email:user.email.toLowerCase(), papel:role,
    criada:new Date(), expira:new Date(Date.now() + cookieAge * 1000)});
  return cookieHeader(role, token);
}

// Firebase Authentication pela API REST (a mesma usada pelo SDK web).
const authErrors = {
  EMAIL_EXISTS:["Este e-mail já tem cadastro. Entre com sua senha.", 400],
  INVALID_LOGIN_CREDENTIALS:["E-mail ou senha incorretos.", 400, "invalid_credentials"],
  INVALID_PASSWORD:["E-mail ou senha incorretos.", 400, "invalid_credentials"],
  EMAIL_NOT_FOUND:["E-mail ou senha incorretos.", 400, "invalid_credentials"],
  INVALID_EMAIL:["Confira o e-mail e a senha.", 400],
  WEAK_PASSWORD:["Escolha uma senha com pelo menos 8 caracteres.", 400],
  USER_DISABLED:["Esta conta foi desativada.", 403],
  TOO_MANY_ATTEMPTS_TRY_LATER:["Muitas tentativas. Aguarde um pouco e tente novamente.", 429]
};
async function identity(method, body) {
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const base = emulator ? "http://" + emulator + "/identitytoolkit.googleapis.com" : "https://identitytoolkit.googleapis.com";
  const response = await fetch(base + "/v1/accounts:" + method + "?key=" + projeto.apiKey, {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body), redirect:"manual"
  });
  if (response.status >= 300 && response.status < 400) throw new Problem("Não foi possível acessar o serviço agora.", 502);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = String(result.error?.message || "").split(" ")[0];
    const [message, status, clientCode] = authErrors[code] || ["Não foi possível acessar o serviço agora.", 502];
    throw new Problem(message, status, clientCode);
  }
  return result;
}

// Sem confirmação por e-mail: o acesso autorizado fica preso à primeira conta que entra
// com aquele e-mail. Outra conta com o mesmo e-mail é recusada.
async function bindAccount(user) {
  const ref = firestore().collection("autorizacoes").doc(user.email.toLowerCase());
  await firestore().runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) return;
    const uid = doc.data().uid;
    if (uid && uid !== user.localId) throw new Problem("Este acesso já está ligado a outra conta. Fale com o administrador.", 403);
    if (!uid) tx.update(ref, {uid:user.localId});
  });
}

async function boundedBody(request, maxSize) {
  if (Number(request.headers.get("Content-Length")) > maxSize) throw new Problem("Conteúdo grande demais.", 413);
  if (!request.body) throw new Problem("Envie os dados para continuar.");
  const reader = request.body.getReader();
  const content = new Uint8Array(maxSize);
  let length = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (length + value.length > maxSize) throw new Problem("Conteúdo grande demais.", 413);
      content.set(value, length);
      length += value.length;
    }
  } finally {
    await reader.cancel();
  }
  return content.subarray(0, length);
}

async function readJson(request) {
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    throw new Problem("Formato de dados inválido.", 415);
  }
  const raw = await boundedBody(request, 24576);
  try {
    const value = JSON.parse(new TextDecoder().decode(raw));
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error();
    return value;
  } catch {
    throw new Problem("Dados inválidos.");
  }
}

let regras;
const rules = () => regras ??= criarRegras(firestore());
async function profileFor(email, role, loja, uid) {
  const result = await rules().executar({acao:"perfil", loja}, {email, uid});
  if (result.role !== role) throw new Problem("Esta conta pertence a outra área.", 403);
  return result;
}

// Fotos do cardápio: guardadas no Firestore (até 500 KB cada) e servidas pela mesma origem.
async function photo(url) {
  const match = photoPattern.exec(url.searchParams.get("f") || "");
  if (!match) return json({message:"Foto não encontrada."}, 404);
  const doc = await firestore().collection("fotos").doc(match[1] + "_" + match[2]).get();
  if (!doc.exists) return json({message:"Foto não encontrada."}, 404);
  return new Response(doc.data().conteudo, {headers:{...headers, "Content-Type":"image/jpeg",
    "Cache-Control":"public, max-age=31536000, immutable"}});
}

async function api(request, url) {
  const type = url.pathname;
  if (type === "/api/foto" && request.method === "GET") return photo(url);
  if (request.method !== "POST") return json({message:"Método não permitido."}, 405);
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (request.headers.get("Origin") !== url.origin || (fetchSite && fetchSite !== "same-origin")) {
    return json({message:"Origem não autorizada."}, 403);
  }
  if (type === "/api/foto") {
    const record = await sessionFor(request, "gerente");
    const profile = await profileFor(record.email, "gerente", null, record.uid);
    if (request.headers.get("Content-Type") !== "image/jpeg") throw new Problem("Envie uma foto JPEG.", 415);
    const image = await boundedBody(request, 500000);
    if (image[0] !== 255 || image[1] !== 216 || image[2] !== 255) throw new Problem("Envie uma foto JPEG válida.", 415);
    const id = crypto.randomUUID();
    await firestore().collection("fotos").doc(profile.loja + "_" + id)
      .create({loja:profile.loja, conteudo:Buffer.from(image), criada:new Date()});
    return json({foto:"storage:" + profile.loja + "/" + id + ".jpg"}, 200, record.cookie);
  }

  const body = await readJson(request);
  if (type === "/api/rpc" && typeof body.qr === "string") {
    if (!qrPattern.test(body.qr) || !qrActions.has(body.acao)) throw new Problem("QR Code inválido.");
    const {role, ...params} = body;
    return json(await rules().executar(params, null));
  }
  if (type === "/api/cadastro") {
    const {email, password} = body;
    if (typeof email !== "string" || email.length > 254 || typeof password !== "string"
      || password.length < 8 || password.length > 72) throw new Problem("Confira o e-mail e a senha.");
    await identity("signUp", {email, password, returnSecureToken:true});
    return json({ok:true});
  }
  if (!roles.has(body.role)) throw new Problem("Selecione a área de acesso.");
  const {role, loja} = body;
  if (type === "/api/login") {
    const {email, password} = body;
    if (typeof email !== "string" || email.length > 254 || typeof password !== "string"
      || !password || password.length > 128) throw new Problem("Confira o e-mail e a senha.");
    const user = await identity("signInWithPassword", {email, password, returnSecureToken:true});
    await bindAccount(user);
    const profile = await profileFor(user.email, role, loja, user.localId);
    return json(profile, 200, await startSession(role, user));
  }
  if (type === "/api/sair") {
    const token = readCookie(request, role);
    if (token) {
      try {
        await sessionRef(token).delete();
      } catch {
        return json({message:"Sessão removida deste navegador. A revogação no servidor não foi confirmada."}, 502, cookieHeader(role));
      }
    }
    return json({ok:true}, 200, cookieHeader(role));
  }

  const record = await sessionFor(request, role);
  try {
    if (type === "/api/sessao") return json(await profileFor(record.email, role, loja, record.uid), 200, record.cookie);
    if (type === "/api/rpc") {
      const {role:requestedRole, ...params} = body;
      return json(await rules().executar(params, {email:record.email, uid:record.uid}), 200, record.cookie);
    }
    return json({message:"Página não encontrada."}, 404, record.cookie);
  } catch (error) {
    if (record.cookie && error instanceof Falha) return json({message:error.message,code:error.code}, error.status, record.cookie);
    throw error;
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    try {
      return await api(request, url);
    } catch (error) {
      if (error instanceof Falha) return json({message:error.message,code:error.code},error.status);
      console.error(error);
      return json({message:"Não foi possível acessar o serviço agora."}, 502);
    }
  }
};
