import supabase from "./project.json" with { type: "json" };

const roles = new Set(["operador", "gerente", "funcionario"]);
const qrActions = new Set(["estado", "chamar", "conta"]);
const qrPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const tokenPattern = /^[A-Za-z0-9._-]+$/;
const cookieAge = 7 * 24 * 60 * 60;
const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' data: blob: " + supabase.url + "; connect-src 'self'; font-src 'self'; worker-src 'self'; "
    + "manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY"
};

class Problem extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function json(body, status = 200, cookie) {
  const response = Response.json(body, { status, headers });
  if (cookie) response.headers.set("Set-Cookie", cookie);
  return response;
}

const cookieName = role => "__Host-comandass-" + role;
function cookieHeader(role, session) {
  const value = session ? session.access_token + "~" + session.refresh_token : "";
  if (session && (value.length > 3700 || !tokenPattern.test(session.access_token || "")
    || !tokenPattern.test(session.refresh_token || ""))) {
    throw new Problem(502, "Não foi possível iniciar a sessão.");
  }
  return cookieName(role) + "=" + value + "; Path=/; Max-Age=" + (session ? cookieAge : 0)
    + "; HttpOnly; Secure; SameSite=Strict";
}

function readCookie(request, role) {
  const prefix = cookieName(role) + "=";
  const cookie = (request.headers.get("Cookie") || "").split(/; */).find(part => part.startsWith(prefix));
  const [accessToken, refreshToken, extra] = (cookie?.slice(prefix.length) || "").split("~");
  if (extra !== undefined || !tokenPattern.test(accessToken || "") || !tokenPattern.test(refreshToken || "")) return null;
  return {accessToken, refreshToken};
}

function expiresAt(token) {
  try {
    const claims = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(claims)).exp;
  } catch {
    return 0;
  }
}

async function upstream(path, {body, token, type = "application/json"} = {}) {
  const outbound = {apikey:supabase.key, "Content-Type":type};
  if (token) outbound.Authorization = "Bearer " + token;
  else if (supabase.key.startsWith("eyJ")) outbound.Authorization = "Bearer " + supabase.key;
  const response = await fetch(supabase.url + path, {
    method:"POST", headers:outbound, body:type === "application/json" ? JSON.stringify(body) : body,
    redirect:"manual"
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Problem(502, "Não foi possível acessar o serviço agora.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const details = result.msg || result.message || result.error_description;
    const message = response.status < 500 && typeof details === "string" && details.length < 240
      ? details : "Não foi possível acessar o serviço agora.";
    throw new Problem(response.status, message, result.error_code || result.code);
  }
  return result;
}

const expired = () => new Problem(401, "Entre novamente para continuar.", "session_expired");
async function sessionFor(request, role) {
  const stored = readCookie(request, role);
  if (!stored) throw expired();
  if (expiresAt(stored.accessToken) * 1000 > Date.now() + 60000) {
    return {token:stored.accessToken};
  }
  try {
    const updated = await upstream("/auth/v1/token?grant_type=refresh_token", {
      body:{refresh_token:stored.refreshToken}
    });
    return {token:updated.access_token, cookie:cookieHeader(role, updated)};
  } catch (error) {
    if (error.status === 400 || error.status === 401) throw expired();
    throw error;
  }
}

async function boundedBody(request, maxSize) {
  if (Number(request.headers.get("Content-Length")) > maxSize) throw new Problem(413, "Conteúdo grande demais.");
  if (!request.body) throw new Problem(400, "Envie os dados para continuar.");
  const reader = request.body.getReader();
  const content = new Uint8Array(maxSize);
  let length = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (length + value.length > maxSize) throw new Problem(413, "Conteúdo grande demais.");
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
    throw new Problem(415, "Formato de dados inválido.");
  }
  const raw = await boundedBody(request, 24576);
  try {
    const value = JSON.parse(new TextDecoder().decode(raw));
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error();
    return value;
  } catch {
    throw new Problem(400, "Dados inválidos.");
  }
}

const dbRpc = (body, token) => upstream("/rest/v1/rpc/mesa8_api", {body, token});
async function profileFor(token, role, loja) {
  const result = await dbRpc({acao:"perfil", loja}, token);
  if (result.role !== role) throw new Problem(403, "Esta conta pertence a outra área.");
  return result;
}

async function api(request, url) {
  if (request.method !== "POST") return json({message:"Método não permitido."}, 405);
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (request.headers.get("Origin") !== url.origin || (fetchSite && fetchSite !== "same-origin")) {
    return json({message:"Origem não autorizada."}, 403);
  }
  const type = url.pathname;
  if (type === "/api/foto") {
    const record = await sessionFor(request, "gerente");
    const profile = await profileFor(record.token, "gerente", null);
    if (request.headers.get("Content-Type") !== "image/jpeg") throw new Problem(415, "Envie uma foto JPEG.");
    const image = await boundedBody(request, 500000);
    if (image[0] !== 255 || image[1] !== 216 || image[2] !== 255) throw new Problem(415, "Envie uma foto JPEG válida.");
    const key = profile.loja + "/" + crypto.randomUUID() + ".jpg";
    await upstream("/storage/v1/object/mesa8-cardapio/" + key, {body:image,token:record.token,type:"image/jpeg"});
    return json({foto:"storage:" + key}, 200, record.cookie);
  }

  const body = await readJson(request);
  if (type === "/api/rpc" && typeof body.qr === "string") {
    if (!qrPattern.test(body.qr) || !qrActions.has(body.acao)) throw new Problem(400, "QR Code inválido.");
    const {role, ...params} = body;
    return json(await dbRpc(params));
  }
  if (type === "/api/cadastro") {
    const {email, password} = body;
    if (typeof email !== "string" || email.length > 254 || typeof password !== "string"
      || password.length < 8 || password.length > 72) throw new Problem(400, "Confira o e-mail e a senha.");
    await upstream("/auth/v1/signup", {body:{email,password}});
    return json({ok:true});
  }
  if (!roles.has(body.role)) throw new Problem(400, "Selecione a área de acesso.");
  const {role, loja} = body;
  if (type === "/api/login") {
    const {email, password} = body;
    if (typeof email !== "string" || email.length > 254 || typeof password !== "string"
      || !password || password.length > 128) throw new Problem(400, "Confira o e-mail e a senha.");
    const session = await upstream("/auth/v1/token?grant_type=password", {body:{email,password}});
    try {
      const profile = await profileFor(session.access_token, role, loja);
      return json(profile, 200, cookieHeader(role, session));
    } catch (error) {
      await upstream("/auth/v1/logout?scope=local", {token:session.access_token}).catch(() => {});
      throw error;
    }
  }
  if (type === "/api/sair") {
    try {
      const record = await sessionFor(request, role);
      await upstream("/auth/v1/logout?scope=local", {token:record.token});
    } catch (error) {
      if (error.status !== 401) return json({message:"Sessão removida deste navegador. A revogação no servidor não foi confirmada."}, 502, cookieHeader(role));
    }
    return json({ok:true}, 200, cookieHeader(role));
  }

  const record = await sessionFor(request, role);
  try {
    if (type === "/api/sessao") return json(await profileFor(record.token, role, loja), 200, record.cookie);
    if (type === "/api/rpc") {
      const {role:requestedRole, ...params} = body;
      return json(await dbRpc(params, record.token), 200, record.cookie);
    }
    return json({message:"Página não encontrada."}, 404, record.cookie);
  } catch (error) {
    if (record.cookie && error instanceof Problem) return json({message:error.message,code:error.code}, error.status, record.cookie);
    throw error;
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    try {
      return await api(request, url);
    } catch (error) {
      if (error instanceof Problem) return json({message:error.message,code:error.code},error.status);
      return json({message:"Não foi possível acessar o serviço agora."}, 502);
    }
  }
};
