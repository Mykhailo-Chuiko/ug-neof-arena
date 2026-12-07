const COOKIE_NAME = "ugna_session";
const SESSION_DAYS = 7;
const PBKDF2_ITERATIONS = 100000;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders }
  });
}
function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return item ? item.slice(name.length + 1) : null;
}
function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function randomToken() { return base64url(crypto.getRandomValues(new Uint8Array(32))); }
async function sha256(value) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64url(new Uint8Array(result));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${base64url(salt)}$${base64url(new Uint8Array(bits))}`;
}
async function verifyPassword(password, stored) {
  try {
    const [algorithm, iterations, saltText, hashText] = stored.split("$");
    if (algorithm !== "pbkdf2") return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromBase64url(saltText), iterations: Number(iterations), hash: "SHA-256" }, key, 256);
    const actual = new Uint8Array(bits);
    const expected = fromBase64url(hashText);
    if (actual.length !== expected.length) return false;
    let difference = 0;
    for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ expected[i];
    return difference === 0;
  } catch { return false; }
}
function cookieHeader(token) {
  return `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}
function clearCookieHeader() {
  return `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
async function createSession(db, userId) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  await db.prepare("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+7 days'))").bind(userId, tokenHash).run();
  return token;
}
async function getCurrentUser(request, db) {
  const token = getCookie(request, COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256(token);
  return await db.prepare(`
    SELECT users.id, users.nickname, users.game_id, users.email, users.telegram, users.role, users.created_at
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > datetime('now') LIMIT 1
  `).bind(tokenHash).first();
}
async function readBody(request) {
  const text = await request.text();
  if (text.length > 10000) throw new Error("Занадто великий запит");
  try { return JSON.parse(text); } catch { throw new Error("Некоректний JSON"); }
}
async function handleApi(request, env) {
  if (!env.DB) return json({ error: "База даних DB не підключена" }, 500);
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method === "GET" && path === "/api/health") {
    await env.DB.prepare("SELECT 1").first();
    return json({ status: "ok", service: "UG Neof Arena API", database: "connected" });
  }

  if (method === "GET" && path === "/api/stats") {
    const players = await env.DB.prepare("SELECT COUNT(*) AS total FROM users").first();
    const tournaments = await env.DB.prepare("SELECT COUNT(*) AS total FROM tournaments").first();
    return json({ players: players?.total ?? 0, tournaments: tournaments?.total ?? 0 });
  }

  if (method === "POST" && path === "/api/register") {
    const body = await readBody(request);
    const nickname = String(body.nickname || "").trim();
    const gameId = String(body.game_id || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const telegram = String(body.telegram || "").trim();
    const password = String(body.password || "");
    if (nickname.length < 2 || nickname.length > 40) return json({ error: "Нікнейм має містити від 2 до 40 символів" }, 400);
    if (!gameId || gameId.length > 30) return json({ error: "Вкажіть коректний ігровий ID" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: "Вкажіть коректну електронну пошту" }, 400);
    if (password.length < 10 || password.length > 128) return json({ error: "Пароль має містити від 10 до 128 символів" }, 400);
    if (telegram.length > 100) return json({ error: "Занадто довге посилання або ім'я Telegram" }, 400);
    const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (existing) return json({ error: "Акаунт із такою поштою вже існує" }, 409);
    const passwordHash = await hashPassword(password);
    const result = await env.DB.prepare(`
      INSERT INTO users (nickname, game_id, email, telegram, password_hash, role)
      VALUES (?, ?, ?, ?, ?, 'player')
    `).bind(nickname, gameId, email, telegram || null, passwordHash).run();
    const userId = result.meta.last_row_id;
    const token = await createSession(env.DB, userId);
    return json({ success: true, message: "Акаунт успішно створено", user: { id: userId, nickname, game_id: gameId, email, telegram, role: "player" } }, 201, { "Set-Cookie": cookieHeader(token) });
  }

  if (method === "POST" && path === "/api/login") {
    const body = await readBody(request);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) return json({ error: "Вкажіть пошту та пароль" }, 400);
    const user = await env.DB.prepare("SELECT id, nickname, game_id, email, telegram, role, password_hash FROM users WHERE email = ? LIMIT 1").bind(email).first();
    if (!user || !(await verifyPassword(password, user.password_hash))) return json({ error: "Неправильна пошта або пароль" }, 401);
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
    const token = await createSession(env.DB, user.id);
    return json({ success: true, message: "Вхід виконано", user: { id: user.id, nickname: user.nickname, game_id: user.game_id, email: user.email, telegram: user.telegram, role: user.role } }, 200, { "Set-Cookie": cookieHeader(token) });
  }

  if (method === "GET" && path === "/api/me") {
    const user = await getCurrentUser(request, env.DB);
    if (!user) return json({ authenticated: false }, 401);
    return json({ authenticated: true, user });
  }

  if (method === "POST" && path === "/api/logout") {
    const token = getCookie(request, COOKIE_NAME);
    if (token) {
      const tokenHash = await sha256(token);
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    }
    return json({ success: true, message: "Ви вийшли з акаунта" }, 200, { "Set-Cookie": clearCookieHeader() });
  }

  return json({ error: "Сторінку або API-метод не знайдено" }, 404);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/")) return await handleApi(request, env);
      if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Метод не підтримується" }, 405);
      if (!env.ASSETS) return new Response("Static assets binding ASSETS is missing", { status: 500 });
      return await env.ASSETS.fetch(request);
    } catch (error) {
      console.error("UG Neof Arena error:", error);
      return json({ error: "Внутрішня помилка сервера. Спробуйте пізніше." }, 500);
    }
  }
};