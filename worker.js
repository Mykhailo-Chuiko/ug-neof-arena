const COOKIE_NAME = "ugna_session";
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000;
const ADMIN_ROLES = ["owner", "deputy", "admin", "administrator"];
const RESOURCE_CATEGORIES = ["map", "weapon", "skin", "skin_male", "skin_female", "armor"];

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders } });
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
  return Uint8Array.from(atob(normalized), c => c.charCodeAt(0));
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
    const count = Number(iterations);
    if (!Number.isInteger(count) || count < 1 || count > 100000) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromBase64url(saltText), iterations: count, hash: "SHA-256" }, key, 256);
    const actual = new Uint8Array(bits), expected = fromBase64url(hashText);
    if (actual.length !== expected.length) return false;
    let difference = 0;
    for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ expected[i];
    return difference === 0;
  } catch { return false; }
}
function cookieHeader(token) { const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toUTCString(); return `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}; Expires=${expires}`; }
function clearCookieHeader() { return `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`; }
async function createSession(db, userId) {
  const token = randomToken(), tokenHash = await sha256(token);
  await db.prepare("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+30 days'))").bind(userId, tokenHash).run();
  return token;
}
async function getCurrentUser(request, db) {
  const token = getCookie(request, COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256(token);
  return db.prepare(`SELECT users.id, users.nickname, users.game_id, users.email, users.telegram, users.role, users.created_at
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > datetime('now') LIMIT 1`).bind(tokenHash).first();
}
async function readBody(request) {
  const raw = await request.text();
  if (raw.length > 200000) throw new Error("Занадто великий запит");
  try { return JSON.parse(raw); } catch { throw new Error("Некоректний JSON"); }
}
function isAdmin(user) { return !!user && ADMIN_ROLES.includes(user.role); }
function safeText(value, max = 200) { return String(value ?? "").trim().slice(0, max); }
async function requireUser(request, db) {
  const user = await getCurrentUser(request, db);
  return user || null;
}
async function ensureResourceDimensions(db) {
  const columns = await db.prepare("PRAGMA table_info(resources)").all();
  const names = new Set((columns.results || []).map(column => column.name));
  if (!names.has("image_width")) await db.prepare("ALTER TABLE resources ADD COLUMN image_width INTEGER NOT NULL DEFAULT 64").run();
  if (!names.has("image_height")) await db.prepare("ALTER TABLE resources ADD COLUMN image_height INTEGER NOT NULL DEFAULT 64").run();
  await db.prepare("UPDATE resources SET image_width=442,image_height=438 WHERE category IN ('skin_male','skin_female','skin') AND image_width=64 AND image_height=64").run();
}
async function ensureTournamentRegistrationTables(db){const columns=await db.prepare("PRAGMA table_info(tournaments)").all();const names=new Set((columns.results||[]).map(c=>c.name));if(!names.has("scheduled_at"))await db.prepare("ALTER TABLE tournaments ADD COLUMN scheduled_at TEXT").run();if(!names.has("capacity"))await db.prepare("ALTER TABLE tournaments ADD COLUMN capacity INTEGER NOT NULL DEFAULT 16").run();await db.prepare(`CREATE TABLE IF NOT EXISTS tournament_registrations(id INTEGER PRIMARY KEY AUTOINCREMENT,tournament_id INTEGER NOT NULL,user_id INTEGER NOT NULL,nickname TEXT NOT NULL,game_id TEXT NOT NULL,telegram TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(tournament_id,user_id),UNIQUE(tournament_id,game_id))`).run();}
async function ensureBracketTables(db){
 const cols=await db.prepare("PRAGMA table_info(tournaments)").all(),names=new Set((cols.results||[]).map(c=>c.name));
 for(const [name,def] of [["tournament_type","TEXT NOT NULL DEFAULT 'classic'"],["team_size","INTEGER NOT NULL DEFAULT 1"],["bracket_capacity","INTEGER NOT NULL DEFAULT 16"],["bracket_generated","INTEGER NOT NULL DEFAULT 0"]])if(!names.has(name))await db.prepare("ALTER TABLE tournaments ADD COLUMN "+name+" "+def).run();
 await db.prepare("CREATE TABLE IF NOT EXISTS tournament_bracket_teams(id INTEGER PRIMARY KEY AUTOINCREMENT,tournament_id INTEGER NOT NULL,team_name TEXT NOT NULL,captain_user_id INTEGER NOT NULL,telegram TEXT NOT NULL,male_skin TEXT NOT NULL,female_skin TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(tournament_id,team_name),UNIQUE(tournament_id,captain_user_id))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS tournament_bracket_members(id INTEGER PRIMARY KEY AUTOINCREMENT,tournament_id INTEGER NOT NULL,team_id INTEGER NOT NULL,member_order INTEGER NOT NULL,nickname TEXT NOT NULL,game_id TEXT NOT NULL,UNIQUE(tournament_id,game_id),UNIQUE(team_id,member_order))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS tournament_bracket_matches(id INTEGER PRIMARY KEY AUTOINCREMENT,tournament_id INTEGER NOT NULL,round_number INTEGER NOT NULL,match_number INTEGER NOT NULL,team_a_id INTEGER,team_b_id INTEGER,score_a INTEGER,score_b INTEGER,winner_team_id INTEGER,status TEXT NOT NULL DEFAULT 'pending',source_a_id INTEGER,source_b_id INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(tournament_id,round_number,match_number))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS tournament_rules(id INTEGER PRIMARY KEY AUTOINCREMENT,tournament_id INTEGER NOT NULL,rule_text TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
}
async function advanceBracket(db,tid){
 const result=await db.prepare("SELECT * FROM tournament_bracket_matches WHERE tournament_id=? ORDER BY round_number,match_number").bind(tid).all(),rows=result.results||[],byId=new Map(rows.map(x=>[Number(x.id),x]));
 for(const m of rows){
  if(Number(m.round_number)===1)continue;
  const a=byId.get(Number(m.source_a_id)),b=byId.get(Number(m.source_b_id));
  if(!a||!b||!["completed","empty"].includes(a.status)||!["completed","empty"].includes(b.status))continue;
  const ta=a.winner_team_id||null,tb=b.winner_team_id||null;
  const status=(!ta&&!tb)?"empty":(!ta||!tb)?"completed":"pending",winner=ta||tb||null;
  await db.prepare("UPDATE tournament_bracket_matches SET team_a_id=?,team_b_id=?,winner_team_id=?,status=? WHERE id=?").bind(ta,tb,winner,status,m.id).run();
  m.team_a_id=ta;m.team_b_id=tb;m.winner_team_id=winner;m.status=status;
 }
 const finalRound=Math.max(0,...rows.map(x=>Number(x.round_number))),final=rows.find(x=>Number(x.round_number)===finalRound);
 if(final&&final.status==="completed"&&final.winner_team_id)await db.prepare("UPDATE tournaments SET status='completed' WHERE id=?").bind(tid).run();
}

async function ensureUserProfileTable(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS user_profiles (user_id INTEGER PRIMARY KEY, avatar_data TEXT, snow_amount INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  const columns = await db.prepare("PRAGMA table_info(user_profiles)").all();
  const names = new Set((columns.results || []).map(column => column.name));
  if (!names.has("snow_amount")) await db.prepare("ALTER TABLE user_profiles ADD COLUMN snow_amount INTEGER").run();
}
async function ensureGiftLettersTable(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS gift_letters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,nickname TEXT NOT NULL,game_id TEXT NOT NULL,telegram TEXT NOT NULL,letter TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'new',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,reviewed_at TEXT
  )`).run();
  const columns=await db.prepare("PRAGMA table_info(gift_letters)").all(),names=new Set((columns.results||[]).map(c=>c.name));
  if(!names.has("winner_selected"))await db.prepare("ALTER TABLE gift_letters ADD COLUMN winner_selected INTEGER NOT NULL DEFAULT 0").run();
  if(!names.has("winner_selected_at"))await db.prepare("ALTER TABLE gift_letters ADD COLUMN winner_selected_at TEXT").run();
  if(!names.has("winner_notified_at"))await db.prepare("ALTER TABLE gift_letters ADD COLUMN winner_notified_at TEXT").run();
}

async function ensureSupportTables(db){
 await db.prepare(`CREATE TABLE IF NOT EXISTS support_tickets(
  id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,category TEXT NOT NULL,subject TEXT NOT NULL,description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  waiting_since TEXT,closed_at TEXT,user_unread INTEGER NOT NULL DEFAULT 0,admin_unread INTEGER NOT NULL DEFAULT 1
 )`).run();
 await db.prepare(`CREATE TABLE IF NOT EXISTS support_messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,ticket_id INTEGER NOT NULL,user_id INTEGER NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 )`).run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id,status,id)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id,id)").run();
}
async function closeExpiredSupportTickets(db){
 await db.prepare("UPDATE support_tickets SET status='closed',closed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,waiting_since=NULL WHERE status='waiting_user' AND waiting_since IS NOT NULL AND waiting_since<=datetime('now','-7 days')").run();
}


const PREMIUM_PRICE = 250;
const PREMIUM_DAYS = 30;
const PREMIUM_FONTS = ["inter","serif","mono","rounded"];
const PREMIUM_EMOJIS = ["✨","👑","💎","⚡","🔥","🌙","🎯","🦊","🐉","🌟","🪽","🍀"];
const PREMIUM_ROULETTE_CONFIG = [
  { id:"coins_25", label:"25 UG COIN", weight:35, type:"coins", amount:25, icon:"₵" },
  { id:"coins_50", label:"50 UG COIN", weight:20, type:"coins", amount:50, icon:"₵" },
  { id:"coins_100", label:"100 UG COIN", weight:8, type:"coins", amount:100, icon:"₵" },
  { id:"xp_boost", label:"XP BOOST · 2 ГОД", weight:20, type:"buff", effect:"xp_boost", hours:2, icon:"⚡" },
  { id:"coin_boost", label:"COIN BOOST · 2 ГОД", weight:12, type:"buff", effect:"coin_boost", hours:2, icon:"✦" },
  { id:"immunity", label:"ІМУНІТЕТ · 24 ГОД", weight:5, type:"immunity", effect:"immunity", hours:24, icon:"🛡️" }
];
async function ensurePremiumTables(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS premium_memberships(user_id INTEGER PRIMARY KEY,expires_at TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS premium_customization(user_id INTEGER PRIMARY KEY,nickname_font TEXT NOT NULL DEFAULT 'inter',nickname_emoji TEXT NOT NULL DEFAULT '',theme TEXT NOT NULL DEFAULT 'dark',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS premium_daily_spin_state(user_id INTEGER PRIMARY KEY,last_spin_at TEXT)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS premium_roulette_spins(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,prize_id TEXT NOT NULL,prize_label TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS premium_effects(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,effect TEXT NOT NULL,source TEXT NOT NULL DEFAULT 'roulette',expires_at TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_premium_effects_user ON premium_effects(user_id,expires_at)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS premium_chat_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_premium_chat_messages_id ON premium_chat_messages(id DESC)").run();
}
async function premiumIsActive(db,userId) {
  const row=await db.prepare("SELECT expires_at FROM premium_memberships WHERE user_id=? AND expires_at>datetime('now')").bind(userId).first();
  return row?.expires_at ? row.expires_at : null;
}
function premiumRoulettePrize() {
  const total=PREMIUM_ROULETTE_CONFIG.reduce((sum,item)=>sum+item.weight,0);
  let roll=secureRandomNumber(total-1);
  for(const item of PREMIUM_ROULETTE_CONFIG){if(roll<item.weight)return item;roll-=item.weight;}
  return PREMIUM_ROULETTE_CONFIG[0];
}

async function ensureAdventTables(db){
 await ensureWalletTables(db);
 await db.prepare("CREATE TABLE IF NOT EXISTS advent_days(day INTEGER PRIMARY KEY,task TEXT NOT NULL,reward_type TEXT NOT NULL DEFAULT 'coins',reward TEXT NOT NULL,reward_amount INTEGER NOT NULL DEFAULT 0)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS advent_claims(user_id INTEGER NOT NULL,day INTEGER NOT NULL,reward_amount INTEGER NOT NULL DEFAULT 0,recovered INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(user_id,day))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS advent_user_state(user_id INTEGER PRIMARY KEY,free_recovery_used INTEGER NOT NULL DEFAULT 0,paid_recoveries INTEGER NOT NULL DEFAULT 0)").run();
 const seeds=Array.from({length:30},(_,i)=>{const day=i+1,amount=day===30?250:day%7===0?100:day%5===0?50:25;return db.prepare("INSERT OR IGNORE INTO advent_days(day,task,reward_type,reward,reward_amount) VALUES(?,?,?,?,?)").bind(day,day===30?"Виконай обидва фінальні випробування та забери особливий подарунок.":"Виконай обидва випробування дня на UG NEOF ARENA та відкрий подарунок.","coins",amount+" UG COIN",amount);});await db.batch(seeds);
 await db.prepare("DELETE FROM advent_days WHERE day>30").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS advent_activity(user_id INTEGER NOT NULL,activity TEXT NOT NULL,total INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(user_id,activity))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS advent_task_assignments(user_id INTEGER NOT NULL,day INTEGER NOT NULL,tasks_json TEXT NOT NULL,baselines_json TEXT NOT NULL,completed_task TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(user_id,day))").run();
}
async function recordAdventActivity(db,userId,activity){
 await db.prepare("CREATE TABLE IF NOT EXISTS advent_activity(user_id INTEGER NOT NULL,activity TEXT NOT NULL,total INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(user_id,activity))").run();
 await db.prepare("INSERT INTO advent_activity(user_id,activity,total) VALUES(?,?,1) ON CONFLICT(user_id,activity) DO UPDATE SET total=total+1,updated_at=CURRENT_TIMESTAMP").bind(userId,activity).run();
}
async function ensureWalletTables(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS wallet_balances (
    user_id INTEGER PRIMARY KEY,
    balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS wallet_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    type TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
}
function miniGameXpRequired(level){
  const requirements=[150,300,450,600,850,1000];
  return requirements[Math.max(0,Math.min(requirements.length-1,Number(level)-1))]||1000;
}
function secureRandomNumber(maxInclusive){
  const range=maxInclusive+1,limit=Math.floor(0x100000000/range)*range,values=new Uint32Array(1);
  let value;do{crypto.getRandomValues(values);value=values[0];}while(value>=limit);
  return value%range;
}
function kyivAdventDayIndex(now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Kyiv",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(now).map(p=>[p.type,p.value]));
  let day=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
  if(Number(parts.hour)<3)day-=86400000;
  return Math.floor((day-Date.UTC(2026,11,19))/86400000)+1;
}
async function ensureMiniGameTables(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS minigame_profiles(user_id INTEGER PRIMARY KEY,level INTEGER NOT NULL DEFAULT 1,xp INTEGER NOT NULL DEFAULT 0,total_xp INTEGER NOT NULL DEFAULT 0,games_played INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0,losses INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const profileColumns=await db.prepare("PRAGMA table_info(minigame_profiles)").all();
  const existingProfileColumns=new Set((profileColumns.results||[]).map(column=>column.name));
  for(const [column,definition] of [["level","INTEGER NOT NULL DEFAULT 1"],["xp","INTEGER NOT NULL DEFAULT 0"],["total_xp","INTEGER NOT NULL DEFAULT 0"],["games_played","INTEGER NOT NULL DEFAULT 0"],["wins","INTEGER NOT NULL DEFAULT 0"],["losses","INTEGER NOT NULL DEFAULT 0"],["updated_at","TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP"]]){
    if(!existingProfileColumns.has(column))await db.prepare("ALTER TABLE minigame_profiles ADD COLUMN "+column+" "+definition).run();
  }
  await db.prepare("CREATE TABLE IF NOT EXISTS minigame_guess_sessions(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,secret_number INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,guess_history TEXT NOT NULL DEFAULT '[]',stake INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'active',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,completed_at TEXT)").run();
  const guessColumns=await db.prepare("PRAGMA table_info(minigame_guess_sessions)").all();
  if(!(guessColumns.results||[]).some(column=>column.name==="guess_history"))await db.prepare("ALTER TABLE minigame_guess_sessions ADD COLUMN guess_history TEXT NOT NULL DEFAULT '[]'").run();
  if(!(guessColumns.results||[]).some(column=>column.name==="stake"))await db.prepare("ALTER TABLE minigame_guess_sessions ADD COLUMN stake INTEGER NOT NULL DEFAULT 0").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_minigame_guess_user ON minigame_guess_sessions(user_id,status,id)").run();
}
async function ensureFortuneWheelTables(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS fortune_wheel_state (
    user_id INTEGER PRIMARY KEY,
    last_free_at TEXT
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS fortune_wheel_spins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    prize_index INTEGER NOT NULL,
    prize_name TEXT NOT NULL,
    spin_type TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
}
async function ensureSlotTables(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS minigame_slots_state(user_id INTEGER PRIMARY KEY,free_spins INTEGER NOT NULL DEFAULT 0,bonus_stake INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const cols=await db.prepare("PRAGMA table_info(minigame_slots_state)").all();
  if(!(cols.results||[]).some(c=>c.name==="bonus_stake"))await db.prepare("ALTER TABLE minigame_slots_state ADD COLUMN bonus_stake INTEGER NOT NULL DEFAULT 0").run();
}
async function handleApi(request, env) {
  if (!env.DB) return json({ error: "База даних DB не підключена" }, 500);
  const db = env.DB, url = new URL(request.url), path = url.pathname, method = request.method;

  // Rate limits for sensitive unauthenticated actions. Cloudflare counters are approximate per location.
  if (method === "POST" && ["/api/login", "/api/register", "/api/password-reset/request"].includes(path)) {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const limiterName = path === "/api/login" ? "LOGIN_LIMITER" : path === "/api/register" ? "REGISTER_LIMITER" : "PASSWORD_RESET_LIMITER";
    const limiter = env[limiterName];
    if (limiter) {
      const { success } = await limiter.limit({ key: ip });
      if (!success) return json({ error: "Забагато спроб. Спробуйте ще раз трохи пізніше." }, 429, { "Retry-After": "60" });
    }
  }

  if (method === "GET" && path === "/api/health") {
    await db.prepare("SELECT 1").first();
    return json({ status: "ok", service: "UG Neof Arena API", database: "connected" });
  }
  if (method === "GET" && path === "/api/stats") {
    const [players, tournaments, matches, active] = await Promise.all([
      db.prepare("SELECT COUNT(*) AS total FROM users").first(),
      db.prepare("SELECT COUNT(*) AS total FROM tournaments").first(),
      db.prepare("SELECT COUNT(*) AS total FROM matches WHERE status = 'completed'").first(),
      db.prepare("SELECT COUNT(*) AS total FROM matches WHERE status = 'active'").first()
    ]);
    return json({ players: players?.total ?? 0, tournaments: tournaments?.total ?? 0, matches: matches?.total ?? 0, active: active?.total ?? 0 });
  }
  if (method === "POST" && path === "/api/register") {
    const body = await readBody(request), nickname = safeText(body.nickname, 40), gameId = safeText(body.game_id, 30);
    const email = safeText(body.email, 254).toLowerCase(), telegram = safeText(body.telegram, 100), password = String(body.password || "");
    if (nickname.length < 2) return json({ error: "Нікнейм має містити від 2 до 40 символів" }, 400);
    if (!gameId) return json({ error: "Вкажіть коректний ігровий ID" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Вкажіть коректну електронну пошту" }, 400);
    if (password.length < 10 || password.length > 128) return json({ error: "Пароль має містити від 10 до 128 символів" }, 400);
    if (await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first()) return json({ error: "Акаунт із такою поштою вже існує" }, 409);
    const result = await db.prepare("INSERT INTO users (nickname, game_id, email, telegram, password_hash, role) VALUES (?, ?, ?, ?, ?, 'player')").bind(nickname, gameId, email, telegram || null, await hashPassword(password)).run();
    const userId = result.meta.last_row_id, token = await createSession(db, userId);
    return json({ success: true, user: { id: userId, nickname, game_id: gameId, email, telegram, role: "player" } }, 201, { "Set-Cookie": cookieHeader(token) });
  }
  if (method === "POST" && path === "/api/login") {
    const body = await readBody(request), email = safeText(body.email, 254).toLowerCase(), password = String(body.password || "");
    const user = await db.prepare("SELECT id, nickname, game_id, email, telegram, role, password_hash FROM users WHERE email = ? LIMIT 1").bind(email).first();
    if (!user || !(await verifyPassword(password, user.password_hash))) return json({ error: "Неправильна пошта або пароль" }, 401);
    await db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
    const token = await createSession(db, user.id);
    delete user.password_hash;
    return json({ success: true, user }, 200, { "Set-Cookie": cookieHeader(token) });
  }

  if (method === "POST" && path === "/api/password-reset/request") {
    const body = await readBody(request), email = safeText(body.email, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Вкажіть коректну електронну пошту" }, 400);
    await db.prepare("CREATE TABLE IF NOT EXISTS password_reset_requests (id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,email TEXT NOT NULL,nickname TEXT NOT NULL,game_id TEXT NOT NULL,request_key_hash TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,expires_at TEXT NOT NULL,decided_at TEXT)").run();
    const target = await db.prepare("SELECT id,nickname,game_id,email FROM users WHERE email=? LIMIT 1").bind(email).first();
    if (!target) return json({ success: true, request_id: null, request_key: null });
    const requestId = randomToken(), requestKey = randomToken();
    await db.prepare("DELETE FROM password_reset_requests WHERE user_id=? AND status IN ('pending','rejected','completed')").bind(target.id).run();
    await db.prepare("INSERT INTO password_reset_requests (id,user_id,email,nickname,game_id,request_key_hash,status,expires_at) VALUES (?,?,?,?,?,?,'pending',datetime('now','+30 minutes'))")
      .bind(requestId,target.id,target.email,target.nickname,target.game_id,await sha256(requestKey)).run();
    return json({ success: true, request_id: requestId, request_key: requestKey });
  }
  if (method === "POST" && path === "/api/password-reset/status") {
    await db.prepare("CREATE TABLE IF NOT EXISTS password_reset_requests (id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,email TEXT NOT NULL,nickname TEXT NOT NULL,game_id TEXT NOT NULL,request_key_hash TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,expires_at TEXT NOT NULL,decided_at TEXT)").run();
    const body = await readBody(request), requestId = safeText(body.request_id, 100), requestKey = safeText(body.request_key, 100);
    const item = await db.prepare("SELECT status,request_key_hash FROM password_reset_requests WHERE id=? AND expires_at>datetime('now')").bind(requestId).first();
    if (!item || await sha256(requestKey) !== item.request_key_hash) return json({ error: "Запит не знайдено або час його дії минув" }, 404);
    return json({ status: item.status });
  }
  if (method === "POST" && path === "/api/password-reset/complete") {
    const body = await readBody(request), requestId = safeText(body.request_id, 100), requestKey = safeText(body.request_key, 100), password = String(body.password || "");
    if (password.length < 10 || password.length > 128) return json({ error: "Пароль має містити від 10 до 128 символів" }, 400);
    const item = await db.prepare("SELECT user_id,request_key_hash FROM password_reset_requests WHERE id=? AND status='approved' AND expires_at>datetime('now')").bind(requestId).first();
    if (!item || await sha256(requestKey) !== item.request_key_hash) return json({ error: "Запит не підтверджено або час його дії минув" }, 403);
    await db.batch([
      db.prepare("UPDATE users SET password_hash=? WHERE id=?").bind(await hashPassword(password),item.user_id),
      db.prepare("DELETE FROM sessions WHERE user_id=?").bind(item.user_id),
      db.prepare("UPDATE password_reset_requests SET status='completed',request_key_hash='',decided_at=CURRENT_TIMESTAMP WHERE id=?").bind(requestId)
    ]);
    return json({ success: true });
  }
  if (path === "/api/presence-count" && method === "POST") {
    const body = await readBody(request);
    const visitorId = String(body.visitor_id || "");
    if (!/^[a-f0-9-]{36}$/i.test(visitorId)) return json({ error: "Некоректний ідентифікатор відвідувача" }, 400);
    await db.prepare("CREATE TABLE IF NOT EXISTS waiting_presence (visitor_id TEXT PRIMARY KEY, last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("INSERT INTO waiting_presence (visitor_id,last_seen) VALUES (?,CURRENT_TIMESTAMP) ON CONFLICT(visitor_id) DO UPDATE SET last_seen=CURRENT_TIMESTAMP").bind(visitorId).run();
    await db.prepare("DELETE FROM waiting_presence WHERE last_seen < datetime('now','-5 minutes')").run();
    const onlineResult = await db.prepare("SELECT COUNT(*) AS count FROM waiting_presence WHERE julianday('now') - julianday(last_seen) <= (90.0 / 86400.0)").first();
    return json({ success: true, online_count: Number(onlineResult?.count || 0) });
  }
  if (method === "GET" && path === "/api/presence-count") {
    await db.prepare("CREATE TABLE IF NOT EXISTS waiting_presence (visitor_id TEXT PRIMARY KEY, last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const onlineResult = await db.prepare("SELECT COUNT(*) AS count FROM waiting_presence WHERE julianday('now') - julianday(last_seen) <= (90.0 / 86400.0)").first();
    return json({ online_count: Number(onlineResult?.count || 0) });
  }
  if (method === "GET" && path === "/api/me") {
    await ensureUserProfileTable(db);
    const user = await requireUser(request, db);
    if (!user) return json({ authenticated: false }, 401);
    // Продовжуємо термін сесії під час активного користування та повторно
    // встановлюємо HttpOnly cookie, щоб авторизація зберігалася після F5.
    const sessionToken = getCookie(request, COOKIE_NAME);
    if (sessionToken) {
      await db.prepare("UPDATE sessions SET expires_at=datetime('now', '+30 days') WHERE token_hash=?").bind(await sha256(sessionToken)).run();
    }
    await ensurePremiumTables(db);
    const premiumRow=await db.prepare("SELECT expires_at,CASE WHEN expires_at>datetime('now') THEN 1 ELSE 0 END AS active FROM premium_memberships WHERE user_id=?").bind(user.id).first();
    const customization=await db.prepare("SELECT nickname_font,nickname_emoji,theme FROM premium_customization WHERE user_id=?").bind(user.id).first();
    const premiumActive=Number(premiumRow?.active||0)===1;
    if(!premiumActive && customization?.theme && customization.theme!=="dark") await db.prepare("UPDATE premium_customization SET theme='dark',updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.id).run();
    user.premium={active:premiumActive,expires_at:premiumActive?premiumRow.expires_at:null,price:PREMIUM_PRICE,days:PREMIUM_DAYS};
    user.premium_customization={nickname_font:customization?.nickname_font||"inter",nickname_emoji:customization?.nickname_emoji||"",theme:premiumActive?(customization?.theme||"dark"):"dark"};
    const profile = await db.prepare("SELECT avatar_data,snow_amount FROM user_profiles WHERE user_id=?").bind(user.id).first();
    const stats = await db.prepare(`SELECT
      COUNT(*) AS matches,
      COALESCE(SUM(CASE WHEN (m.guest_id=? AND m.guest_score>m.opponent_score) OR (m.opponent_id=? AND m.opponent_score>m.guest_score) THEN 1 ELSE 0 END),0) AS wins
      FROM matches m WHERE (m.guest_id=? OR m.opponent_id=?) AND m.status='completed'`).bind(user.id,user.id,user.id,user.id).first();
    user.avatar_data = profile?.avatar_data || null;
    user.snow_amount = profile?.snow_amount == null ? null : Number(profile.snow_amount);
    const matches = Number(stats?.matches || 0), wins = Number(stats?.wins || 0);
    user.stats = { matches, wins, losses: Math.max(0,matches-wins) };
    return json({ authenticated: true, user }, 200, sessionToken ? { "Set-Cookie": cookieHeader(sessionToken) } : {});
  }
  if (method === "POST" && path === "/api/logout") {
    const token = getCookie(request, COOKIE_NAME);
    if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return json({ success: true }, 200, { "Set-Cookie": clearCookieHeader() });
  }


  const user = await requireUser(request, db);
  if (!user) return json({ error: "Потрібно увійти в акаунт" }, 401);


  if(path==="/api/advent"||path.startsWith("/api/advent/")||path.startsWith("/api/admin/advent"))await ensureAdventTables(db);

  if(path==="/api/advent"&&method==="GET"){
    const [days,claims,state,wallet]=await Promise.all([db.prepare("SELECT day,task,reward_type,reward,reward_amount FROM advent_days ORDER BY day").all(),db.prepare("SELECT day,reward_amount,recovered,created_at FROM advent_claims WHERE user_id=? ORDER BY day").bind(user.id).all(),db.prepare("SELECT free_recovery_used,paid_recoveries FROM advent_user_state WHERE user_id=?").bind(user.id).first(),db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first()]);
    const adminTest=false,dayIndex=kyivAdventDayIndex(),active=adminTest||(dayIndex>=1&&dayIndex<=30),eventEnded=!adminTest&&dayIndex>30,claimsList=claims.results||[];let nextDay=1;const done=new Set(claimsList.map(x=>Number(x.day)));while(nextDay<=30&&done.has(nextDay))nextDay++;
    return json({active,admin_test:adminTest,today_day:adminTest?30:active?dayIndex:dayIndex<1?0:30,event_ended:eventEnded,next_day:nextDay,days:days.results||[],claims:claimsList,free_recovery_used:Number(state?.free_recovery_used||0),paid_recoveries:Number(state?.paid_recoveries||0),balance:Number(wallet?.balance||0)});
  }
  if(path==="/api/advent/tasks"&&method==="GET"){
    const day=Number(url.searchParams.get("day")),adminTest=false,dayIndex=kyivAdventDayIndex(),today=adminTest?30:Math.min(30,dayIndex);if(dayIndex<1)return json({error:"Адвент-календар відкриється 19 грудня 2026 року о 03:00 за Києвом."},403);if(dayIndex>30)return json({error:"Адвент-календар завершився."},403);
    if(!Number.isInteger(day)||day<1||day>30)return json({error:"Некоректний день."},400);
    const done=await db.prepare("SELECT day FROM advent_claims WHERE user_id=? ORDER BY day").bind(user.id).all();let next=1;const claimed=new Set((done.results||[]).map(x=>Number(x.day)));while(next<=30&&claimed.has(next))next++;
    if(day!==next||day>today)return json({error:"Цей день поки недоступний."},403);
    let assignment=await db.prepare("SELECT tasks_json,baselines_json,completed_task FROM advent_task_assignments WHERE user_id=? AND day=?").bind(user.id,day).first();
    if(!assignment){
      await ensureFortuneWheelTables(db);
      await ensureMiniGameTables(db);
      const gameProfile=await db.prepare("SELECT level FROM minigame_profiles WHERE user_id=?").bind(user.id).first(),gameLevel=Number(gameProfile?.level||1);
      const pool=[
       {id:"guess",title:"Вгадай число",description:"Заверши 3 повноцінні раунди у мінігрі «Вгадай число».",required:3,icon:"⌗",page:"minigames"},
       {id:"rps",title:"Камінь, ножиці, папір",description:"Зіграй 5 раундів проти системи.",required:5,icon:"✊",page:"minigames"}
      ];
      if(adminTest||gameLevel>=4)pool.push({id:"slots",title:"UG Slots",description:"Зроби 5 обертань у мінігрі UG Slots.",required:5,icon:"🎰",page:"minigames"});
      if(adminTest||gameLevel>=5)pool.push({id:"mines",title:"UG Mines",description:"Заверши 3 повноцінні раунди в UG Mines.",required:3,icon:"💎",page:"minigames"});
      for(let i=pool.length-1;i>0;i--){const j=secureRandomNumber(i);[pool[i],pool[j]]=[pool[j],pool[i]];}
      const selected=pool.slice(0,2),activities=["guess","rps","slots","mines"],rows=await db.prepare("SELECT activity,total FROM advent_activity WHERE user_id=?").bind(user.id).all(),baselines=Object.fromEntries(activities.map(k=>[k,0]));for(const row of rows.results||[])baselines[row.activity]=Number(row.total||0);
      await db.prepare("INSERT OR IGNORE INTO advent_task_assignments(user_id,day,tasks_json,baselines_json) VALUES(?,?,?,?)").bind(user.id,day,JSON.stringify(selected),JSON.stringify(baselines)).run();
      assignment=await db.prepare("SELECT tasks_json,baselines_json,completed_task FROM advent_task_assignments WHERE user_id=? AND day=?").bind(user.id,day).first();
    }
    let tasks=[],baselines={};try{tasks=JSON.parse(assignment.tasks_json||"[]");baselines=JSON.parse(assignment.baselines_json||"{}");}catch{}
    let completedTasks=[];try{const parsed=JSON.parse(assignment.completed_task||"[]");completedTasks=Array.isArray(parsed)?parsed:(parsed?[String(parsed)]:[]);}catch{if(assignment.completed_task)completedTasks=[assignment.completed_task];}
     const activityRows=await db.prepare("SELECT activity,total FROM advent_activity WHERE user_id=?").bind(user.id).all(),totals=Object.fromEntries((activityRows.results||[]).map(x=>[x.activity,Number(x.total||0)]));
     return json({day,tasks,completed_tasks:completedTasks,progress:Object.fromEntries(tasks.map(t=>[t.id,Math.min(Number(t.required||1),Math.max(0,(totals[t.id]||0)-Number(baselines[t.id]||0)))]))});
  }
  if(path==="/api/advent/tasks/complete"&&method==="POST"){
    const dayIndex=kyivAdventDayIndex();
    if(dayIndex<1)return json({error:"Адвент-календар відкриється 19 грудня 2026 року."},403);
    if(dayIndex>30)return json({error:"Адвент-календар завершився 17 січня 2027 року."},403);
    const body=await readBody(request),day=Number(body.day),taskId=safeText(body.task_id,20);
    if(!Number.isInteger(day)||day<1||day>30)return json({error:"Некоректний день календаря."},400);
    const assignment=await db.prepare("SELECT tasks_json,baselines_json,completed_task FROM advent_task_assignments WHERE user_id=? AND day=?").bind(user.id,day).first();
    if(!assignment)return json({error:"Спочатку відкрий завдання цього дня."},404);
    let tasks=[],baselines={},completed=[];try{tasks=JSON.parse(assignment.tasks_json||"[]");baselines=JSON.parse(assignment.baselines_json||"{}");const parsed=JSON.parse(assignment.completed_task||"[]");completed=Array.isArray(parsed)?parsed:(parsed?[String(parsed)]:[]);}catch{}
    const task=tasks.find(t=>t.id===taskId);if(!task)return json({error:"Такого завдання немає серед сьогоднішніх."},400);
    if(completed.includes(taskId))return json({success:true,completed_tasks:completed});
    const activity=await db.prepare("SELECT total FROM advent_activity WHERE user_id=? AND activity=?").bind(user.id,taskId).first(),progress=Math.max(0,Number(activity?.total||0)-Number(baselines[taskId]||0)),required=Math.max(1,Number(task.required||1));
    if(progress<required)return json({error:"Прогрес: "+progress+" із "+required+". Виконай потрібну кількість раундів та перевір знову."},409);
    completed.push(taskId);
    await db.prepare("UPDATE advent_task_assignments SET completed_task=? WHERE user_id=? AND day=?").bind(JSON.stringify(completed),user.id,day).run();
    return json({success:true,completed_tasks:completed});
  }
  if(path==="/api/advent/claim"&&method==="POST"){
    const body=await readBody(request),day=Number(body.day);if(!Number.isInteger(day)||day<1||day>30)return json({error:"Некоректний день календаря."},400);
    const taskAssignment=await db.prepare("SELECT tasks_json,completed_task FROM advent_task_assignments WHERE user_id=? AND day=?").bind(user.id,day).first();let requiredTasks=[],completedTasks=[];try{requiredTasks=JSON.parse(taskAssignment?.tasks_json||"[]");const parsed=JSON.parse(taskAssignment?.completed_task||"[]");completedTasks=Array.isArray(parsed)?parsed:(parsed?[String(parsed)]:[]);}catch{}if(!taskAssignment||requiredTasks.length!==2||requiredTasks.some(t=>!completedTasks.includes(t.id)))return json({error:"Потрібно виконати обидва завдання дня."},409);
    const adminTest=false,dayIndex=kyivAdventDayIndex();if(!adminTest&&dayIndex<1)return json({error:"Адвент-календар відкриється 19 грудня 2026 року."},403);if(!adminTest&&dayIndex>30)return json({error:"Адвент-календар завершився 17 січня 2027 року."},403);const today=adminTest?30:Math.min(30,dayIndex);
    const [existing,rows,state,info]=await Promise.all([db.prepare("SELECT day FROM advent_claims WHERE user_id=? AND day=?").bind(user.id,day).first(),db.prepare("SELECT day FROM advent_claims WHERE user_id=? ORDER BY day").bind(user.id).all(),db.prepare("SELECT free_recovery_used,paid_recoveries FROM advent_user_state WHERE user_id=?").bind(user.id).first(),db.prepare("SELECT * FROM advent_days WHERE day=?").bind(day).first()]);
    if(existing)return json({error:"Цей подарунок уже отримано."},409);if(!info)return json({error:"Подарунок не знайдено."},404);const done=new Set((rows.results||[]).map(x=>Number(x.day)));let next=1;while(next<=30&&done.has(next))next++;if(day!==next)return json({error:"Спочатку відкрий попередній доступний день календаря."},409);if(day>today)return json({error:"Цей день ще не настав."},403);
    const recovered=!adminTest&&day<today,free=Number(state?.free_recovery_used||0),paid=Number(state?.paid_recoveries||0),cost=adminTest?0:recovered?(free===0?0:25*(paid+1)):0;
    if(cost){await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();const debit=await db.prepare("UPDATE wallet_balances SET balance=balance-?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=? RETURNING balance").bind(cost,user.id,cost).first();if(!debit)return json({error:"Недостатньо UG COINS. Для відновлення потрібно "+cost+" UG COIN."},409);await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'debit',?)").bind(user.id,-cost,Number(debit.balance),"Відновлення адвент-календаря · день "+day).run();}
    await db.prepare("INSERT INTO advent_user_state(user_id,free_recovery_used,paid_recoveries) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET free_recovery_used=excluded.free_recovery_used,paid_recoveries=excluded.paid_recoveries").bind(user.id,recovered&&free===0?1:free,recovered&&free!==0?paid+1:paid).run();
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();let balance=Number((await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first())?.balance||0),rewardAmount=0;
    if(info.reward_type==="coins"&&Number(info.reward_amount)>0){rewardAmount=Number(info.reward_amount);const credit=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(rewardAmount,user.id).first();balance=Number(credit?.balance||balance);await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'credit',?)").bind(user.id,rewardAmount,balance,"Адвент-календар · день "+day).run();}
    await db.prepare("INSERT INTO advent_claims(user_id,day,reward_amount,recovered) VALUES(?,?,?,?)").bind(user.id,day,rewardAmount,recovered?1:0).run();return json({success:true,day,recovered,cost,reward:info.reward,reward_amount:rewardAmount,balance,message:recovered?(cost===0?"Пропущений день безкоштовно відновлено!":"День відновлено за "+cost+" UG COIN!"):"Подарунок дня отримано!"});
  }
  if(path==="/api/advent/admin"&&method==="GET"){if(!isAdmin(user))return json({error:"Недостатньо прав доступу."},403);const days=await db.prepare("SELECT day,task,reward_type,reward,reward_amount FROM advent_days ORDER BY day").all();return json({days:days.results||[]});}
  if(path==="/api/advent/admin/day"&&method==="PUT"){if(!isAdmin(user))return json({error:"Недостатньо прав доступу."},403);const b=await readBody(request),day=Number(b.day),task=safeText(b.task,220),type=b.reward_type==="title"?"title":"coins",reward=safeText(b.reward,220),amount=Number(b.reward_amount);if(!Number.isInteger(day)||day<1||day>30||!task||!reward||!Number.isInteger(amount)||amount<0||amount>1000000)return json({error:"Перевір день, завдання та нагороду."},400);await db.prepare("UPDATE advent_days SET task=?,reward_type=?,reward=?,reward_amount=? WHERE day=?").bind(task,type,reward,amount,day).run();return json({success:true,day});}
  if(path.startsWith("/api/premium/") || path==="/api/premium") await ensurePremiumTables(db);
  if(path==="/api/premium"&&method==="GET"){
    await ensureWalletTables(db);
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
    const [membership,wallet,spin,effects,custom]=await Promise.all([
      db.prepare("SELECT expires_at,CASE WHEN expires_at>datetime('now') THEN 1 ELSE 0 END AS active FROM premium_memberships WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT last_spin_at,CASE WHEN last_spin_at IS NULL OR last_spin_at<=datetime('now','-24 hours') THEN 1 ELSE 0 END AS can_spin FROM premium_daily_spin_state WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT effect,expires_at FROM premium_effects WHERE user_id=? AND expires_at>datetime('now') ORDER BY expires_at").bind(user.id).all(),
      db.prepare("SELECT nickname_font,nickname_emoji,theme FROM premium_customization WHERE user_id=?").bind(user.id).first()
    ]);
    const active=Number(membership?.active||0)===1;
    const adminAccess=["owner","deputy"].includes(user.role);
    if(!active&&custom?.theme&&custom.theme!=="dark")await db.prepare("UPDATE premium_customization SET theme='dark',updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.id).run();
    const canSpin=adminAccess||(active&&(!spin||Number(spin.can_spin)===1));
    return json({active,expires_at:active?membership.expires_at:null,price:PREMIUM_PRICE,days:PREMIUM_DAYS,balance:Number(wallet?.balance||0),can_spin:canSpin,is_admin:adminAccess,last_spin_at:spin?.last_spin_at||null,roulette:PREMIUM_ROULETTE_CONFIG.map(({id,label,weight,icon})=>({id,label,weight,icon})),effects:effects.results||[],customization:{nickname_font:custom?.nickname_font||"inter",nickname_emoji:custom?.nickname_emoji||"",theme:active?(custom?.theme||"dark"):"dark"}});
  }
  if(path==="/api/premium/purchase"&&method==="POST"){
    await ensureWalletTables(db);
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
    const purchase=await db.batch([
      db.prepare("UPDATE wallet_balances SET balance=balance-?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=?").bind(PREMIUM_PRICE,user.id,PREMIUM_PRICE),
      db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) SELECT ?, ?, balance, 'debit', ? FROM wallet_balances WHERE user_id=? AND changes()=1").bind(user.id,-PREMIUM_PRICE,"Придбання преміум-статусу · 30 днів",user.id),
      db.prepare(`INSERT INTO premium_memberships(user_id,expires_at,updated_at)
        SELECT ?,datetime('now','+30 days'),CURRENT_TIMESTAMP WHERE changes()=1
        ON CONFLICT(user_id) DO UPDATE SET expires_at=datetime(
          CASE WHEN premium_memberships.expires_at>datetime('now') THEN premium_memberships.expires_at ELSE datetime('now') END,
          '+30 days'),updated_at=CURRENT_TIMESTAMP`).bind(user.id)
    ]);
    if(!purchase[0]?.meta?.changes)return json({error:"Недостатньо UG COIN. Для покупки потрібно 250 монет."},409);
    const [wallet,membership]=await Promise.all([
      db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT expires_at FROM premium_memberships WHERE user_id=?").bind(user.id).first()
    ]);
    return json({success:true,expires_at:membership?.expires_at,balance:Number(wallet?.balance||0),extended:true});
  }
  if(path==="/api/premium/roulette"&&method==="POST"){
    const adminAccess=["owner","deputy"].includes(user.role);
    if(!adminAccess&&!(await premiumIsActive(db,user.id)))return json({error:"Преміум-статус неактивний."},403);
    let lock=null;
    if(!adminAccess){
      await db.prepare("INSERT OR IGNORE INTO premium_daily_spin_state(user_id,last_spin_at) VALUES(?,NULL)").bind(user.id).run();
      lock=await db.prepare("UPDATE premium_daily_spin_state SET last_spin_at=CURRENT_TIMESTAMP WHERE user_id=? AND (last_spin_at IS NULL OR last_spin_at<=datetime('now','-24 hours')) RETURNING last_spin_at").bind(user.id).first();
      if(!lock)return json({error:"Рулетка доступна раз на 24 години. Спробуй пізніше."},429);
    }
    const prize=premiumRoulettePrize();
    if(prize.type==="coins"){
      await ensureWalletTables(db);
      await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
      const wallet=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(prize.amount,user.id).first();
      await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'credit',?)").bind(user.id,prize.amount,Number(wallet?.balance||0),"Преміум-рулетка · "+prize.label).run();
    }else{
      await db.prepare("INSERT INTO premium_effects(user_id,effect,source,expires_at) VALUES(?,?, 'roulette',datetime('now',?))").bind(user.id,prize.effect,"+"+Number(prize.hours)+" hours").run();
    }
    await db.prepare("INSERT INTO premium_roulette_spins(user_id,prize_id,prize_label) VALUES(?,?,?)").bind(user.id,prize.id,prize.label).run();
    const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();
    return json({success:true,prize:{id:prize.id,label:prize.label,type:prize.type,amount:prize.amount||null,effect:prize.effect||null,hours:prize.hours||null,icon:prize.icon},last_spin_at:lock?.last_spin_at||null,is_admin:adminAccess,balance:Number(wallet?.balance||0)});
  }
  if(path==="/api/premium/customization"&&method==="PUT"){
    if(!(await premiumIsActive(db,user.id)))return json({error:"Налаштування преміуму доступні лише з активним статусом."},403);
    const body=await readBody(request),font=safeText(body.nickname_font,20),emoji=safeText(body.nickname_emoji,12),theme=safeText(body.theme,12);
    if(!PREMIUM_FONTS.includes(font))return json({error:"Недозволений шрифт нікнейму."},400);
    if(emoji&&!PREMIUM_EMOJIS.includes(emoji))return json({error:"Цього емодзі немає у дозволеному списку."},400);
    if(!["dark","light"].includes(theme))return json({error:"Недозволена тема оформлення."},400);
    await db.prepare("INSERT INTO premium_customization(user_id,nickname_font,nickname_emoji,theme,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET nickname_font=excluded.nickname_font,nickname_emoji=excluded.nickname_emoji,theme=excluded.theme,updated_at=CURRENT_TIMESTAMP").bind(user.id,font,emoji,theme).run();
    return json({success:true,customization:{nickname_font:font,nickname_emoji:emoji,theme}});
  }
  if(path==="/api/premium/chat/messages"&&method==="GET"){
    if(!(await premiumIsActive(db,user.id)))return json({error:"Преміум-чат доступний лише власникам активного статусу."},403);
    const rows=await db.prepare(`SELECT m.id,m.user_id,m.message,m.created_at,u.nickname,
      CASE WHEN pm.expires_at>datetime('now') THEN COALESCE(pc.nickname_font,'inter') ELSE 'inter' END AS nickname_font,
      CASE WHEN pm.expires_at>datetime('now') THEN COALESCE(pc.nickname_emoji,'') ELSE '' END AS nickname_emoji
      FROM premium_chat_messages m JOIN users u ON u.id=m.user_id
      LEFT JOIN premium_memberships pm ON pm.user_id=u.id
      LEFT JOIN premium_customization pc ON pc.user_id=u.id
      ORDER BY m.id DESC LIMIT 60`).all();
    return json({messages:(rows.results||[]).reverse()});
  }
  if(path==="/api/premium/chat/messages"&&method==="POST"){
    if(!(await premiumIsActive(db,user.id)))return json({error:"Писати в преміум-чат можуть лише власники активного статусу."},403);
    const body=await readBody(request),message=safeText(body.message,800);
    if(message.length<1)return json({error:"Напиши повідомлення."},400);
    const recent=await db.prepare("SELECT id FROM premium_chat_messages WHERE user_id=? AND created_at>datetime('now','-2 seconds') LIMIT 1").bind(user.id).first();
    if(recent)return json({error:"Не надто швидко. Зачекай кілька секунд."},429);
    const result=await db.prepare("INSERT INTO premium_chat_messages(user_id,message) VALUES(?,?)").bind(user.id,message).run();
    return json({success:true,id:result.meta.last_row_id});
  }

  if(path==="/api/leaderboards"&&method==="GET"){
    await ensureMiniGameTables(db);
    await ensureWalletTables(db);
    await ensureUserProfileTable(db);
    const base="SELECT u.id,u.nickname,COALESCE(w.balance,0) AS balance,COALESCE(mp.total_xp,0) AS total_xp,COALESCE(mp.games_played,0) AS games_played,COALESCE(mp.wins,0) AS wins,COALESCE(mp.losses,0) AS losses,up.avatar_data FROM users u LEFT JOIN wallet_balances w ON w.user_id=u.id LEFT JOIN minigame_profiles mp ON mp.user_id=u.id LEFT JOIN user_profiles up ON up.user_id=u.id";
    const [coins,xp,activity,count]=await Promise.all([
      db.prepare(base+" ORDER BY COALESCE(w.balance,0) DESC,u.nickname COLLATE NOCASE ASC LIMIT 50").all(),
      db.prepare(base+" ORDER BY COALESCE(mp.total_xp,0) DESC,u.nickname COLLATE NOCASE ASC LIMIT 50").all(),
      db.prepare(base+" ORDER BY COALESCE(mp.games_played,0) DESC,COALESCE(mp.wins,0) DESC,u.nickname COLLATE NOCASE ASC LIMIT 50").all(),
      db.prepare("SELECT COUNT(*) AS total FROM users").first()
    ]);
    const normalize=row=>({id:Number(row.id),nickname:row.nickname,balance:Number(row.balance||0),total_xp:Number(row.total_xp||0),games_played:Number(row.games_played||0),wins:Number(row.wins||0),losses:Number(row.losses||0),avatar_data:row.avatar_data||null});
    return json({players_count:Number(count?.total||0),coins:(coins.results||[]).map(normalize),xp:(xp.results||[]).map(normalize),activity:(activity.results||[]).map(normalize)});
  }
  if(path.startsWith("/api/support/")){
    await ensureSupportTables(db);
    await closeExpiredSupportTickets(db);
    const ticketMatch=path.match(/^\/api\/support\/tickets\/(\d+)(?:\/(messages))?$/);
    if(path==="/api/support/notifications"&&method==="GET"){
      const field=isAdmin(user)?"admin_unread":"user_unread";
      const row=isAdmin(user)
        ?await db.prepare("SELECT COALESCE(SUM(admin_unread),0) AS count FROM support_tickets WHERE status<>'closed'").first()
        :await db.prepare("SELECT COALESCE(SUM(user_unread),0) AS count FROM support_tickets WHERE user_id=?").bind(user.id).first();
      return json({count:Number(row?.count||0)});
    }
    if(path==="/api/support/player-tickets"&&method==="GET"){
      if(!isAdmin(user))return json({error:"Пошук звернень інших гравців доступний лише лідерам і заступникам."},403);
      const params=new URL(url),query=safeText(params.searchParams.get("query"),100).trim();
      if(query.length<2)return json({error:"Введи щонайменше 2 символи для пошуку."},400);
      const numeric=/^\\d+$/.test(query);
      const player=numeric
        ?await db.prepare("SELECT id,nickname,game_id FROM users WHERE id=? OR game_id=? LIMIT 1").bind(Number(query),query).first()
        :await db.prepare("SELECT id,nickname,game_id FROM users WHERE LOWER(nickname)=LOWER(?) OR nickname LIKE ? ORDER BY CASE WHEN LOWER(nickname)=LOWER(?) THEN 0 ELSE 1 END LIMIT 1").bind(query,"%"+query+"%",query).first();
      if(!player)return json({player:null,tickets:[]});
      const rows=await db.prepare("SELECT id,user_id,category,subject,description,status,created_at,updated_at,waiting_since,closed_at,user_unread,admin_unread FROM support_tickets WHERE user_id=? ORDER BY id DESC LIMIT 300").bind(player.id).all();
      return json({player,tickets:rows.results||[]});
    }
    if(path==="/api/support/tickets"&&method==="GET"){
      const params=new URL(url),status=safeText(params.searchParams.get("status"),20),category=safeText(params.searchParams.get("category"),30);
      const conditions=[],bindings=[];
      if(!isAdmin(user)){conditions.push("t.user_id=?");bindings.push(user.id);}
      if(["open","in_progress","waiting_user","closed"].includes(status)){conditions.push("t.status=?");bindings.push(status);}
      if(["game","wallet","tournaments","account","player_report","other"].includes(category)){conditions.push("t.category=?");bindings.push(category);}
      const where=conditions.length?"WHERE "+conditions.join(" AND "):"";
      const rows=await db.prepare("SELECT t.id,t.user_id,t.category,t.subject,t.description,t.status,t.created_at,t.updated_at,t.waiting_since,t.closed_at,t.user_unread,t.admin_unread,u.nickname,u.game_id FROM support_tickets t JOIN users u ON u.id=t.user_id "+where+" ORDER BY CASE WHEN t.status='closed' THEN 1 ELSE 0 END,t.updated_at DESC LIMIT 200").bind(...bindings).all();
      return json({tickets:rows.results||[]});
    }
    if(path==="/api/support/tickets"&&method==="POST"){
      const body=await readBody(request),category=safeText(body.category,30),subject=safeText(body.subject,100),description=String(body.description??"").trim();
      if(!["game","wallet","tournaments","account","player_report","other"].includes(category))return json({error:"Обери категорію звернення."},400);
      if(subject.length<4||subject.length>100)return json({error:"Тема має містити від 4 до 100 символів."},400);
      if(description.length<10||description.length>5000)return json({error:"Опис має містити від 10 до 5000 символів."},400);
      const active=await db.prepare("SELECT COUNT(*) AS total FROM support_tickets WHERE user_id=? AND status<>'closed'").bind(user.id).first();
      if(Number(active?.total||0)>=3)return json({error:"Можна мати не більше 3 активних тікетів одночасно. Дочекайся опрацювання попередніх."},429);
      const created=await db.prepare("INSERT INTO support_tickets(user_id,category,subject,description,status,admin_unread) VALUES(?,?,?,?,'open',1)").bind(user.id,category,subject,description).run();
      const id=Number(created.meta.last_row_id);
      await db.prepare("INSERT INTO support_messages(ticket_id,user_id,message) VALUES(?,?,?)").bind(id,user.id,description).run();
      return json({success:true,id,ticket_number:id+1000},201);
    }
    if(ticketMatch){
      const id=Number(ticketMatch[1]),ticket=await db.prepare("SELECT t.*,u.nickname,u.game_id FROM support_tickets t JOIN users u ON u.id=t.user_id WHERE t.id=?").bind(id).first();
      if(!ticket)return json({error:"Тікет не знайдено."},404);
      if(!isAdmin(user)&&Number(ticket.user_id)!==Number(user.id))return json({error:"Це звернення належить іншому користувачу."},403);
      if(!ticketMatch[2]&&method==="GET"){
        const messages=await db.prepare("SELECT m.id,m.user_id,m.message,m.created_at,u.nickname,u.role FROM support_messages m JOIN users u ON u.id=m.user_id WHERE m.ticket_id=? ORDER BY m.id ASC LIMIT 300").bind(id).all();
        await db.prepare(isAdmin(user)?"UPDATE support_tickets SET admin_unread=0 WHERE id=?":"UPDATE support_tickets SET user_unread=0 WHERE id=?").bind(id).run();
        return json({ticket,messages:messages.results||[]});
      }
      if(ticketMatch[2]==="messages"&&method==="POST"){
        if(ticket.status==="closed")return json({error:"Цей тікет уже закрито. Створи нове звернення, якщо проблема залишилася."},409);
        const body=await readBody(request),message=String(body.message??"").trim();
        if(message.length<1||message.length>5000)return json({error:"Повідомлення має містити від 1 до 5000 символів."},400);
        await db.prepare("INSERT INTO support_messages(ticket_id,user_id,message) VALUES(?,?,?)").bind(id,user.id,message).run();
        if(isAdmin(user)){
          await db.prepare("UPDATE support_tickets SET updated_at=CURRENT_TIMESTAMP,user_unread=1,admin_unread=0,status=CASE WHEN status='open' THEN 'in_progress' ELSE status END WHERE id=?").bind(id).run();
        }else{
          await db.prepare("UPDATE support_tickets SET updated_at=CURRENT_TIMESTAMP,admin_unread=1,user_unread=0,status=CASE WHEN status='waiting_user' THEN 'in_progress' ELSE status END,waiting_since=NULL WHERE id=?").bind(id).run();
        }
        return json({success:true},201);
      }
      if(method==="PATCH"){
        if(!isAdmin(user))return json({error:"Змінювати статус тікета може лише адміністрація."},403);
        const body=await readBody(request),status=safeText(body.status,20);
        if(!["in_progress","waiting_user","closed"].includes(status))return json({error:"Некоректний статус тікета."},400);
        const result=await db.prepare("UPDATE support_tickets SET status=?,updated_at=CURRENT_TIMESTAMP,waiting_since=CASE WHEN ?='waiting_user' THEN CURRENT_TIMESTAMP ELSE NULL END,closed_at=CASE WHEN ?='closed' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=? AND status<>'closed'").bind(status,status,status,id).run();
        if(!result.meta.changes)return json({error:"Тікет уже закрито."},409);
        return json({success:true,status});
      }
    }
  }

  if(path==="/api/me/winner-notice"&&method==="GET"){
    await ensureGiftLettersTable(db);
    const winner=await db.prepare("SELECT id,nickname,game_id,winner_selected_at FROM gift_letters WHERE user_id=? AND winner_selected=1 AND winner_notified_at IS NULL ORDER BY winner_selected_at DESC,id DESC LIMIT 1").bind(user.id).first();
    return json({winner:winner||null});
  }
  if(path==="/api/me/winner-notice/ack"&&method==="POST"){
    await ensureGiftLettersTable(db);
    await db.prepare("UPDATE gift_letters SET winner_notified_at=CURRENT_TIMESTAMP WHERE user_id=? AND winner_selected=1 AND winner_notified_at IS NULL").bind(user.id).run();
    return json({success:true});
  }
  if (path === "/api/admin/password-reset-requests" && method === "GET") {
    if (user.role !== "owner") return json({ error: "Перегляд запитів доступний лише власнику" }, 403);
    await db.prepare("CREATE TABLE IF NOT EXISTS password_reset_requests (id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,email TEXT NOT NULL,nickname TEXT NOT NULL,game_id TEXT NOT NULL,request_key_hash TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,expires_at TEXT NOT NULL,decided_at TEXT)").run();
    const rows = await db.prepare("SELECT id,email,nickname,game_id,status,created_at,expires_at FROM password_reset_requests WHERE status='pending' AND expires_at>datetime('now') ORDER BY created_at ASC").all();
    return json({ requests: rows.results || [] });
  }
  if (path === "/api/admin/password-reset-requests" && method === "POST") {
    if (user.role !== "owner") return json({ error: "Підтверджувати запити може лише власник" }, 403);
    const body = await readBody(request), requestId = safeText(body.id, 100), decision = safeText(body.decision, 20);
    if (!["approve","reject"].includes(decision)) return json({ error: "Некоректне рішення" }, 400);
    const result = await db.prepare("UPDATE password_reset_requests SET status=?,decided_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND expires_at>datetime('now')").bind(decision === "approve" ? "approved" : "rejected",requestId).run();
    if (!result.meta.changes) return json({ error: "Запит уже оброблено або його термін дії минув" }, 409);
    return json({ success: true });
  }

  if (path === "/api/gifts" && method === "POST") {
    await ensureGiftLettersTable(db);
    const body = await readBody(request), rawLetter = String(body.letter ?? "").trim();
    if(rawLetter.length>3000)return json({error:"Лист не може містити більше ніж 3000 символів. Скороти текст і спробуй ще раз."},400);
    const nickname = safeText(body.nickname,40), gameId = safeText(body.game_id,30), telegram = safeText(body.telegram,100), letter = rawLetter;
    if(nickname.length<2||!gameId||!telegram||letter.length<20)return json({error:"Заповни всі поля. Лист має містити щонайменше 20 символів."},400);
    const result=await db.prepare("INSERT INTO gift_letters (user_id,nickname,game_id,telegram,letter) VALUES (?,?,?,?,?)").bind(user.id,nickname,gameId,telegram,letter).run();
    return json({success:true,id:result.meta.last_row_id},201);
  }
  if (path === "/api/gifts" && method === "GET") {
    await ensureGiftLettersTable(db);
    const rows=isAdmin(user)
      ?await db.prepare("SELECT id,nickname,game_id,telegram,letter,status,created_at,winner_selected,winner_selected_at FROM gift_letters ORDER BY id DESC LIMIT 300").all()
      :await db.prepare("SELECT id,nickname,game_id,telegram,letter,status,created_at,winner_selected FROM gift_letters WHERE user_id=? ORDER BY id DESC LIMIT 50").bind(user.id).all();
    return json({gifts:rows.results||[]});
  }
  const giftRoute=path.match(/^\/api\/gifts\/(\d+)$/);
  if(giftRoute&&method==="DELETE"){
    if(!isAdmin(user))return json({error:"Видаляти листи може лише адміністрація."},403);
    await ensureGiftLettersTable(db);
    const id=Number(giftRoute[1]);
    const result=await db.prepare("DELETE FROM gift_letters WHERE id=?").bind(id).run();
    if(!result.meta.changes)return json({error:"Лист не знайдено або його вже видалено."},404);
    return json({success:true});
  }
  if(giftRoute&&method==="PATCH"){
    if(!isAdmin(user))return json({error:"Перегляд та опрацювання листів доступні лише адміністрації."},403);
    await ensureGiftLettersTable(db);
    const body=await readBody(request),id=Number(giftRoute[1]);
    if(typeof body.winner_selected==="boolean"){
      const result=body.winner_selected
        ?await db.prepare("UPDATE gift_letters SET winner_selected=1,winner_selected_at=CURRENT_TIMESTAMP,winner_notified_at=NULL,status='reviewed',reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP) WHERE id=?").bind(id).run()
        :await db.prepare("UPDATE gift_letters SET winner_selected=0,winner_selected_at=NULL,winner_notified_at=NULL WHERE id=?").bind(id).run();
      if(!result.meta.changes)return json({error:"Лист не знайдено."},404);
      return json({success:true,winner_selected:body.winner_selected});
    }
    const status=safeText(body.status,20);
    if(status!=="reviewed")return json({error:"Некоректна дія з листом."},400);
    const result=await db.prepare("UPDATE gift_letters SET status='reviewed',reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='new'").bind(id).run();
    if(!result.meta.changes)return json({error:"Лист не знайдено або його вже опрацьовано."},404);
    return json({success:true});
  }

  if (path === "/api/fortune-wheel/wins" && method === "GET") {
    await ensureFortuneWheelTables(db);
    const rows = await db.prepare(`SELECT prize_name,spin_type,created_at
      FROM fortune_wheel_spins WHERE user_id=?
      ORDER BY id DESC LIMIT 10`).bind(user.id).all();
    return json({ wins: rows.results || [] });
  }

  if (path === "/api/fortune-wheel" && (method === "GET" || method === "POST")) {
    await ensureFortuneWheelTables(db);
    await ensureWalletTables(db);
    await db.prepare("INSERT OR IGNORE INTO wallet_balances (user_id,balance) VALUES (?,0)").bind(user.id).run();
    await db.prepare("INSERT OR IGNORE INTO fortune_wheel_state (user_id,last_free_at) VALUES (?,NULL)").bind(user.id).run();
    if (method === "GET") {
      const [state,wallet] = await Promise.all([
        db.prepare("SELECT last_free_at,MAX(0,COALESCE(strftime('%s',datetime(last_free_at,'+24 hours'))-strftime('%s','now'),0)) AS cooldown_seconds FROM fortune_wheel_state WHERE user_id=?").bind(user.id).first(),
        db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first()
      ]);
      const cooldown = Number(state?.cooldown_seconds || 0);
      return json({ is_admin:isAdmin(user), free_available:isAdmin(user)||cooldown<=0, cooldown_seconds:isAdmin(user)?0:cooldown, balance:Number(wallet?.balance||0), paid_cost:150 });
    }
    const body=await readBody(request);
    const mode=isAdmin(user)?"free":safeText(body.mode,10);
    if(!["free","paid"].includes(mode))return json({error:"Некоректний тип обертання."},400);
    if(mode==="free"){
      const claim=await db.prepare("UPDATE fortune_wheel_state SET last_free_at=CURRENT_TIMESTAMP WHERE user_id=? AND (last_free_at IS NULL OR last_free_at<=datetime('now','-24 hours'))").bind(user.id).run();
      if(!isAdmin(user)&&!claim.meta.changes){
        const state=await db.prepare("SELECT MAX(0,COALESCE(strftime('%s',datetime(last_free_at,'+24 hours'))-strftime('%s','now'),0)) AS cooldown_seconds FROM fortune_wheel_state WHERE user_id=?").bind(user.id).first();
        return json({error:"Безкоштовне обертання буде доступне через "+Math.ceil(Number(state?.cooldown_seconds||0)/60)+" хв.",cooldown_seconds:Number(state?.cooldown_seconds||0)},429);
      }
    } else {
      const debit=await db.prepare("UPDATE wallet_balances SET balance=balance-150,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=150 RETURNING balance").bind(user.id).first();
      if(!debit)return json({error:"Недостатньо UG COINS. Для платного обертання потрібно 150 монет."},409);
      await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?, -150, ?, 'debit', 'Платне обертання колеса фортуни')").bind(user.id,Number(debit.balance)).run();
    }
    const prizes=[
      {name:"350 000 грн",weight:40},{name:"750 000 грн",weight:25},{name:"900 000 грн",weight:15},
      {name:"15 UG coin",weight:5},{name:"50 UG coin",weight:4},{name:"100 UG coin",weight:3},
      {name:"Бронежилети · 10 шт.",weight:3},{name:"5 000 000 грн",weight:2},
      {name:"Джекпот · VIP статус",weight:1},{name:"+20% до шансу в розіграші",weight:2}
    ];
    const random=new Uint32Array(1);crypto.getRandomValues(random);
    let roll=(random[0]/4294967296)*100,prizeIndex=prizes.findIndex(prize=>(roll-=prize.weight)<0);
    if(prizeIndex<0)prizeIndex=prizes.length-1;
    const prize=prizes[prizeIndex];
    const coinReward={3:15,4:50,5:100}[prizeIndex]||0;
    if(coinReward){
      const credited=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(coinReward,user.id).first();
      await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'credit',?)").bind(user.id,coinReward,Number(credited?.balance||0),"Приз колеса фортуни: "+prize.name).run();
    }
    await db.prepare("INSERT INTO fortune_wheel_spins(user_id,prize_index,prize_name,spin_type) VALUES(?,?,?,?)").bind(user.id,prizeIndex,prize.name,mode).run();
    if(mode==="free")await recordAdventActivity(db,user.id,"wheel");
    await db.prepare("DELETE FROM fortune_wheel_spins WHERE user_id=? AND id NOT IN (SELECT id FROM fortune_wheel_spins WHERE user_id=? ORDER BY id DESC LIMIT 10)").bind(user.id,user.id).run();
    const [wallet,state]=await Promise.all([
      db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT MAX(0,COALESCE(strftime('%s',datetime(last_free_at,'+24 hours'))-strftime('%s','now'),0)) AS cooldown_seconds FROM fortune_wheel_state WHERE user_id=?").bind(user.id).first()
    ]);
    return json({success:true,prize_index:prizeIndex,prize_name:prize.name,spin_type:mode,balance:Number(wallet?.balance||0),cooldown_seconds:isAdmin(user)?0:Number(state?.cooldown_seconds||0),free_available:isAdmin(user)||Number(state?.cooldown_seconds||0)<=0});
  }

  if(path==="/api/minigames"&&method==="GET"){
    await ensureMiniGameTables(db);await ensureSlotTables(db);
    await db.prepare("INSERT OR IGNORE INTO minigame_profiles(user_id) VALUES(?)").bind(user.id).run();
    await ensureWalletTables(db);
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
    await db.prepare("INSERT OR IGNORE INTO minigame_slots_state(user_id,free_spins) VALUES(?,0)").bind(user.id).run();
    const [profile,active,wallet,slotState]=await Promise.all([
      db.prepare("SELECT level,xp,total_xp,games_played,wins,losses FROM minigame_profiles WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT id,attempts,guess_history,stake FROM minigame_guess_sessions WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT 1").bind(user.id).first(),
      db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT free_spins FROM minigame_slots_state WHERE user_id=?").bind(user.id).first()
    ]);
    const level=Number(profile?.level||1);
    let activeHistory=[];try{activeHistory=JSON.parse(active?.guess_history||"[]");}catch{}
    return json({profile:{level,xp:Number(profile?.xp||0),total_xp:Number(profile?.total_xp||0),games_played:Number(profile?.games_played||0),wins:Number(profile?.wins||0),losses:Number(profile?.losses||0),xp_required:miniGameXpRequired(level)},active_round:active?{id:Number(active.id),attempts:Number(active.attempts),attempts_left:Math.max(0,8-Number(active.attempts)),history:Array.isArray(activeHistory)?activeHistory:[],stake:Number(active.stake||0)}:null,balance:Number(wallet?.balance||0),slots_free_spins:Number(slotState?.free_spins||0)});
  }
  if(path==="/api/minigames/mines/state"&&method==="GET"){
    await ensureMiniGameTables(db);await ensureWalletTables(db);
    await db.prepare("CREATE TABLE IF NOT EXISTS minigame_mines_sessions(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,stake INTEGER NOT NULL,bombs INTEGER NOT NULL,mines_json TEXT NOT NULL,revealed_json TEXT NOT NULL DEFAULT '[]',status TEXT NOT NULL DEFAULT 'active',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const game=await db.prepare("SELECT id,stake,bombs,revealed_json FROM minigame_mines_sessions WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
    const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();
    if(!game)return json({active:false,balance:Number(wallet?.balance||0)});
    const revealed=JSON.parse(game.revealed_json||"[]"),combinations=(n,k)=>{if(k<0||k>n)return 0;k=Math.min(k,n-k);let v=1;for(let i=1;i<=k;i++)v=v*(n-k+i)/i;return v;};
    const multiplier=Math.max(1,combinations(25,game.bombs)/combinations(25-revealed.length,game.bombs)*0.96);
    return json({active:true,game_id:game.id,stake:Number(game.stake),bombs:Number(game.bombs),revealed,multiplier,cashout:Math.floor(Number(game.stake)*multiplier),balance:Number(wallet?.balance||0)});
  }
  if(path==="/api/minigames/mines/start"&&method==="POST"){
    await ensureMiniGameTables(db);await ensureWalletTables(db);
    await db.prepare("CREATE TABLE IF NOT EXISTS minigame_mines_sessions(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,stake INTEGER NOT NULL,bombs INTEGER NOT NULL,mines_json TEXT NOT NULL,revealed_json TEXT NOT NULL DEFAULT '[]',status TEXT NOT NULL DEFAULT 'active',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("INSERT OR IGNORE INTO minigame_profiles(user_id) VALUES(?)").bind(user.id).run();
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
    const body=await readBody(request),stake=Number(body.stake),bombs=Number(body.bombs);
    if(!Number.isInteger(stake)||stake<10||stake>500)return json({error:"Ставка має бути цілим числом від 10 до 500 UG COIN."},400);
    if(![3,5,10,20].includes(bombs))return json({error:"Обери 3, 5, 10 або 20 мін."},400);
    const profile=await db.prepare("SELECT level FROM minigame_profiles WHERE user_id=?").bind(user.id).first();
    if(Number(profile?.level||1)<5&&!isAdmin(user))return json({error:"UG Mines відкривається з 5 рівня."},403);
    if(await db.prepare("SELECT id FROM minigame_mines_sessions WHERE user_id=? AND status='active'").bind(user.id).first())return json({error:"У тебе вже є активний раунд мінувальника."},409);
    const debit=await db.prepare("UPDATE wallet_balances SET balance=balance-?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=? RETURNING balance").bind(stake,user.id,stake).first();
    if(!debit)return json({error:"Недостатньо UG COIN для такої ставки."},409);
    await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'debit',?)").bind(user.id,-stake,Number(debit.balance),"Ставка у грі «UG Mines»").run();
    const mines=[];while(mines.length<bombs){const n=secureRandomNumber(24);if(!mines.includes(n))mines.push(n);}
    const gameId=crypto.randomUUID();
    await db.prepare("INSERT INTO minigame_mines_sessions(id,user_id,stake,bombs,mines_json,revealed_json,status) VALUES(?,?,?,?,?,'[]','active')").bind(gameId,user.id,stake,bombs,JSON.stringify(mines)).run();
    return json({success:true,game_id:gameId,stake,bombs,balance:Number(debit.balance)});
  }
  if(path==="/api/minigames/mines/reveal"&&method==="POST"){
    await ensureMiniGameTables(db);await ensureWalletTables(db);
    await db.prepare("CREATE TABLE IF NOT EXISTS minigame_mines_sessions(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,stake INTEGER NOT NULL,bombs INTEGER NOT NULL,mines_json TEXT NOT NULL,revealed_json TEXT NOT NULL DEFAULT '[]',status TEXT NOT NULL DEFAULT 'active',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const body=await readBody(request),gameId=safeText(body.game_id,80),index=Number(body.index);
    if(!Number.isInteger(index)||index<0||index>24)return json({error:"Некоректна клітинка."},400);
    let game=gameId?await db.prepare("SELECT * FROM minigame_mines_sessions WHERE id=? AND user_id=? AND status='active'").bind(gameId,user.id).first():null;
    // Recover the current user's active round if the browser sent a stale or missing game ID.
    if(!game)game=await db.prepare("SELECT * FROM minigame_mines_sessions WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
    if(!game){
      const ended=gameId?await db.prepare("SELECT * FROM minigame_mines_sessions WHERE id=? AND user_id=?").bind(gameId,user.id).first():null;
      if(ended?.status==="lost"){
        const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();
        return json({success:true,game_id:ended.id,bomb:true,mines:JSON.parse(ended.mines_json||"[]"),balance:Number(wallet?.balance||0),already_finished:true});
      }
      if(ended?.status==="cashed_out")return json({error:"Цей раунд уже завершено."},409);
      const activeInfo=await db.prepare("SELECT COUNT(*) AS total FROM minigame_mines_sessions WHERE user_id=? AND status='active'").bind(user.id).first();
      const latestInfo=await db.prepare("SELECT id,status,created_at FROM minigame_mines_sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
      const latestStatus=latestInfo?.status||"none";
      const idMatch=!!(latestInfo&&gameId&&latestInfo.id===gameId);
      return json({error:"Активний раунд не знайдено [MINES_SESSION_MISSING; active="+Number(activeInfo?.total||0)+"; latest="+latestStatus+"; id_match="+idMatch+"].",debug:{active_count:Number(activeInfo?.total||0),latest_status:latestStatus,id_match:idMatch}},404);
    }
    const mines=JSON.parse(game.mines_json||"[]"),revealed=JSON.parse(game.revealed_json||"[]");
    if(revealed.includes(index))return json({error:"Цю клітинку вже відкрито."},409);
    // Server-side bonus trap: after three safe reveals, add a hidden random risk.
    // 4th reveal: 15%, 5th: 30%, 6th and later: 45%.
    const extraTrapChance=revealed.length===3?15:revealed.length===4?30:revealed.length>=5?45:0;
    const extraTrap=!mines.includes(index)&&extraTrapChance>0&&secureRandomNumber(99)<extraTrapChance;
    if(extraTrap){
      mines.push(index);
      await db.prepare("UPDATE minigame_mines_sessions SET mines_json=? WHERE id=? AND status='active'").bind(JSON.stringify(mines),game.id).run();
    }
    if(mines.includes(index)){
      const ended=await db.prepare("UPDATE minigame_mines_sessions SET status='lost' WHERE id=? AND status='active' RETURNING id").bind(game.id).first();
      if(!ended){
        const latest=await db.prepare("SELECT status,mines_json FROM minigame_mines_sessions WHERE id=? AND user_id=?").bind(game.id,user.id).first();
        if(latest?.status==="lost"){
          const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();
          return json({success:true,game_id:game.id,bomb:true,mines:JSON.parse(latest.mines_json||"[]"),balance:Number(wallet?.balance||0),already_finished:true});
        }
        return json({error:"Раунд уже завершено."},409);
      }
      // A mine hit must always be returned to the client, even if the optional XP/stat update fails.
      let xpResult={};
      try{
        await db.prepare("INSERT OR IGNORE INTO minigame_profiles(user_id) VALUES(?)").bind(user.id).run();
        const p=await db.prepare("SELECT level,xp,total_xp FROM minigame_profiles WHERE user_id=?").bind(user.id).first();
        let level=Number(p?.level||1),xp=Number(p?.xp||0)+3,totalXp=Number(p?.total_xp||0)+3,required=miniGameXpRequired(level),leveledUp=false;
        if(xp>=required){xp-=required;level++;leveledUp=true;}
        await db.prepare("UPDATE minigame_profiles SET level=?,xp=?,total_xp=?,games_played=COALESCE(games_played,0)+1,losses=COALESCE(losses,0)+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(level,xp,totalXp,user.id).run();
        xpResult={level,xp,total_xp,xp_required:miniGameXpRequired(level),leveled_up:leveledUp};
      }catch(error){console.error("UG Mines loss XP/stat update failed:",error);}
      await recordAdventActivity(db,user.id,"mines");
      const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();
      return json({success:true,bomb:true,mines,balance:Number(wallet?.balance||0),...xpResult});
    }
    revealed.push(index);await db.prepare("UPDATE minigame_mines_sessions SET revealed_json=? WHERE id=? AND status='active'").bind(JSON.stringify(revealed),game.id).run();
    const combinations=(n,k)=>{if(k<0||k>n)return 0;k=Math.min(k,n-k);let v=1;for(let i=1;i<=k;i++)v=v*(n-k+i)/i;return v;};
    const multiplier=Math.max(1,combinations(25,game.bombs)/combinations(25-revealed.length,game.bombs)*0.96);
    return json({success:true,game_id:game.id,bomb:false,revealed_count:revealed.length,multiplier,cashout:Math.floor(Number(game.stake)*multiplier),balance:Number((await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first())?.balance||0)});
  }
  if(path==="/api/minigames/mines/cashout"&&method==="POST"){
    await ensureMiniGameTables(db);await ensureWalletTables(db);
    await db.prepare("CREATE TABLE IF NOT EXISTS minigame_mines_sessions(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,stake INTEGER NOT NULL,bombs INTEGER NOT NULL,mines_json TEXT NOT NULL,revealed_json TEXT NOT NULL DEFAULT '[]',status TEXT NOT NULL DEFAULT 'active',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const body=await readBody(request),gameId=safeText(body.game_id,80);
    let game=gameId?await db.prepare("SELECT * FROM minigame_mines_sessions WHERE id=? AND user_id=? AND status='active'").bind(gameId,user.id).first():null;
    // Recover the current user's active round if the browser sent a stale or missing game ID.
    if(!game)game=await db.prepare("SELECT * FROM minigame_mines_sessions WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
    if(!game){
      const activeInfo=await db.prepare("SELECT COUNT(*) AS total FROM minigame_mines_sessions WHERE user_id=? AND status='active'").bind(user.id).first();
      const latestInfo=await db.prepare("SELECT id,status,created_at FROM minigame_mines_sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
      const latestStatus=latestInfo?.status||"none";
      const idMatch=!!(latestInfo&&gameId&&latestInfo.id===gameId);
      return json({error:"Активний раунд не знайдено [MINES_SESSION_MISSING; active="+Number(activeInfo?.total||0)+"; latest="+latestStatus+"; id_match="+idMatch+"].",debug:{active_count:Number(activeInfo?.total||0),latest_status:latestStatus,id_match:idMatch}},404);
    }
    const revealed=JSON.parse(game.revealed_json||"[]");
    if(!revealed.length)return json({error:"Потрібно відкрити хоча б один кристал."},400);
    const combinations=(n,k)=>{if(k<0||k>n)return 0;k=Math.min(k,n-k);let v=1;for(let i=1;i<=k;i++)v=v*(n-k+i)/i;return v;};
    const multiplier=Math.max(1,combinations(25,game.bombs)/combinations(25-revealed.length,game.bombs)*0.96);
    const payout=Math.floor(Number(game.stake)*multiplier);
    const closed=await db.prepare("UPDATE minigame_mines_sessions SET status='cashed_out' WHERE id=? AND status='active' RETURNING id").bind(game.id).first();
    if(!closed)return json({error:"Раунд уже завершено."},409);
    const credited=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(payout,user.id).first();
    await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'credit',?)").bind(user.id,payout,Number(credited?.balance||0),"Виграш у грі «UG Mines»").run();
    const p=await db.prepare("SELECT level,xp,total_xp FROM minigame_profiles WHERE user_id=?").bind(user.id).first();
    let level=Number(p?.level||1),xp=Number(p?.xp||0)+8,totalXp=Number(p?.total_xp||0)+8,required=miniGameXpRequired(level),leveledUp=false;
    if(xp>=required){xp-=required;level++;leveledUp=true;}
    await db.prepare("UPDATE minigame_profiles SET level=?,xp=?,total_xp=?,games_played=games_played+1,wins=wins+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(level,xp,totalXp,user.id).run();
    await recordAdventActivity(db,user.id,"mines");
    return json({success:true,game_id:game.id,payout,balance:Number(credited?.balance||0),level,xp,total_xp,xp_required:miniGameXpRequired(level),leveled_up:leveledUp});
  }
  if(path==="/api/minigames/slots/spin"&&method==="POST"){
    await ensureMiniGameTables(db);await ensureWalletTables(db);await ensureSlotTables(db);
    await db.prepare("INSERT OR IGNORE INTO minigame_profiles(user_id) VALUES(?)").bind(user.id).run();
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
    await db.prepare("INSERT OR IGNORE INTO minigame_slots_state(user_id,free_spins) VALUES(?,0)").bind(user.id).run();
    const profile=await db.prepare("SELECT level FROM minigame_profiles WHERE user_id=?").bind(user.id).first();
    if(Number(profile?.level||1)<4&&!isAdmin(user))return json({error:"UG Slots відкривається на 4 рівні."},403);
    const state=await db.prepare("SELECT free_spins,bonus_stake FROM minigame_slots_state WHERE user_id=?").bind(user.id).first();
    const freeSpin=Number(state?.free_spins||0)>0;
    let stake=freeSpin?Number(state?.bonus_stake||0):0,balance=0;
    if(freeSpin){
      const used=await db.prepare("UPDATE minigame_slots_state SET free_spins=free_spins-1,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND free_spins>0 RETURNING free_spins").bind(user.id).first();
      if(!used)return json({error:"Безкоштовний спін уже використано. Спробуй ще раз."},409);
    }else{
      const body=await readBody(request);stake=Number(body.stake);
      if(!Number.isInteger(stake)||stake<2||stake>50)return json({error:"Ставка має бути цілим числом від 2 до 50 UG COIN."},400);
      const debit=await db.prepare("UPDATE wallet_balances SET balance=balance-?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=? RETURNING balance").bind(stake,user.id,stake).first();
      if(!debit)return json({error:"Недостатньо UG COIN для такої ставки."},409);
      balance=Number(debit.balance);
      await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'debit',?)").bind(user.id,-stake,balance,"Ставка у грі «UG Slots»").run();
    }
    // TESTER MODE: frequent ordinary wins, but bonus symbols stay rare.
    // During free spins, repeat-bonus flasks are rarer still.
    const symbols=[
      {id:"crown",weight:16},{id:"diamond",weight:16},{id:"star",weight:16},
      {id:"bell",weight:16},{id:"cherry",weight:16},{id:"strawberry",weight:16},{id:"flask",weight:6}
    ];
    const draw=()=>{let n=secureRandomNumber(symbols.reduce((sum,s)=>sum+s.weight,0)-1);for(const s of symbols){if(n<s.weight)return s.id;n-=s.weight;}return "flask";};
    // Fair spin: each of the nine reel positions is drawn independently.
    const grid=Array.from({length:3},()=>Array.from({length:3},()=>draw()));
    const winningLines=[];
    const multipliers={crown:10,diamond:7,star:5,bell:4,cherry:3,strawberry:2};
    let payout=0,bonusAwarded=0;
    for(let row=0;row<3;row++){
      const line=grid[row];
      if(line[0]===line[1]&&line[1]===line[2]){
        const symbol=line[0];
        if(symbol==="flask"){
          if(!bonusAwarded)bonusAwarded=freeSpin?5:10;
          winningLines.push({row,symbol,bonus:true,payout:0});
        }else{
          const linePayout=stake*(multipliers[symbol]||0);
          payout+=linePayout;
          winningLines.push({row,symbol,bonus:false,payout:linePayout});
        }
      }
    }
    if(bonusAwarded>0){
      await db.prepare("UPDATE minigame_slots_state SET free_spins=free_spins+?,bonus_stake=CASE WHEN free_spins=0 THEN ? ELSE bonus_stake END,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(bonusAwarded,stake,user.id).run();
    }
    const reels=grid.flat();
    if(payout>0){
      const credited=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(payout,user.id).first();
      balance=Number(credited?.balance||0);
      await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'credit',?)").bind(user.id,payout,balance,"Виграш у грі «UG Slots» · виграшна лінія").run();
    }
    let newState=await db.prepare("SELECT free_spins FROM minigame_slots_state WHERE user_id=?").bind(user.id).first();
    if(freeSpin&&Number(newState?.free_spins||0)===0&&bonusAwarded===0){await db.prepare("UPDATE minigame_slots_state SET bonus_stake=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.id).run();}
    const rewardXp=payout>0||bonusAwarded>0?8:3;
    const p=await db.prepare("SELECT level,xp,total_xp FROM minigame_profiles WHERE user_id=?").bind(user.id).first();
    let level=Number(p?.level||1),xp=Number(p?.xp||0),totalXp=Number(p?.total_xp||0);
    xp+=rewardXp;totalXp+=rewardXp;
    let required=miniGameXpRequired(level),leveledUp=false;
    if(xp>=required){xp-=required;level++;leveledUp=true;}
    await db.prepare("UPDATE minigame_profiles SET level=?,xp=?,total_xp=?,games_played=games_played+1,wins=wins+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(level,xp,totalXp,payout>0||bonusAwarded>0?1:0,user.id).run();
    await recordAdventActivity(db,user.id,"slots");
    const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();
    return json({success:true,reels,grid,winning_lines:winningLines,stake,free_spin:freeSpin,payout,balance:Number(wallet?.balance||balance),free_spins:Number(newState?.free_spins||0),bonus_triggered:bonusAwarded>0,bonus_awarded:bonusAwarded,reward_xp:rewardXp,level,xp,total_xp:totalXp,xp_required:miniGameXpRequired(level),leveled_up:leveledUp});
  }
  if(path==="/api/minigames/rps/play"&&method==="POST"){
    await ensureMiniGameTables(db);await ensureWalletTables(db);
    await db.prepare("INSERT OR IGNORE INTO minigame_profiles(user_id) VALUES(?)").bind(user.id).run();
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
    const body=await readBody(request),choice=String(body.choice||""),stake=Number(body.stake);
    if(!["rock","paper","scissors"].includes(choice))return json({error:"Обери камінь, ножиці або папір."},400);
    if(!Number.isInteger(stake)||stake<2||stake>20)return json({error:"Ставка має бути цілим числом від 2 до 20 UG COIN."},400);
    const debit=await db.prepare("UPDATE wallet_balances SET balance=balance-?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=? RETURNING balance").bind(stake,user.id,stake).first();
    if(!debit)return json({error:"Недостатньо UG COIN для такої ставки."},409);
    await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'debit',?)").bind(user.id,-stake,Number(debit.balance),"Ставка у грі «Камінь, ножиці, папір»").run();
    const choices=["rock","paper","scissors"],computerChoice=choices[secureRandomNumber(2)];
    const outcome=choice===computerChoice?"draw":(choice==="rock"&&computerChoice==="scissors")||(choice==="paper"&&computerChoice==="rock")||(choice==="scissors"&&computerChoice==="paper")?"win":"loss";
    let balance=Number(debit.balance),payout=0;
    if(outcome==="win")payout=stake*2;
    else if(outcome==="draw")payout=stake;
    if(payout){
      const credited=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(payout,user.id).first();
      balance=Number(credited?.balance||0);
      await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?,?,?,'credit',?)").bind(user.id,payout,balance,outcome==="win"?"Виграш у грі «Камінь, ножиці, папір» · виплата 2×":"Повернення ставки: нічия у грі «Камінь, ножиці, папір»").run();
    }
    const rewardXp=outcome==="win"?8:outcome==="draw"?1:3;
    const profile=await db.prepare("SELECT level,xp,total_xp FROM minigame_profiles WHERE user_id=?").bind(user.id).first();
    let level=Number(profile?.level||1),xp=Number(profile?.xp||0),totalXp=Number(profile?.total_xp||0);
    const required=miniGameXpRequired(level);
    let leveledUp=false;
    if(xp+rewardXp>=required){level+=1;xp=xp+rewardXp-required;leveledUp=true;}else xp+=rewardXp;
    totalXp+=rewardXp;
    await db.prepare("UPDATE minigame_profiles SET level=?,xp=?,total_xp=?,games_played=games_played+1,wins=wins+?,losses=losses+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(level,xp,totalXp,outcome==="win"?1:0,outcome==="loss"?1:0,user.id).run();
    await recordAdventActivity(db,user.id,"rps");
    return json({success:true,player_choice:choice,computer_choice:computerChoice,outcome,stake,payout,balance,reward_xp:rewardXp,level,xp,total_xp:totalXp,xp_required:miniGameXpRequired(level),leveled_up:leveledUp});
  }
  if(path==="/api/minigames/guess/start"&&method==="POST"){
    await ensureMiniGameTables(db);await ensureWalletTables(db);
    await db.prepare("INSERT OR IGNORE INTO minigame_profiles(user_id) VALUES(?)").bind(user.id).run();
    await db.prepare("INSERT OR IGNORE INTO wallet_balances(user_id,balance) VALUES(?,0)").bind(user.id).run();
    const active=await db.prepare("SELECT id,attempts,guess_history,stake FROM minigame_guess_sessions WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT 1").bind(user.id).first();
    if(active){let history=[];try{history=JSON.parse(active.guess_history||"[]");}catch{}const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();return json({success:true,resumed:true,balance:Number(wallet?.balance||0),round:{id:Number(active.id),attempts:Number(active.attempts),attempts_left:Math.max(0,8-Number(active.attempts)),history:Array.isArray(history)?history:[],stake:Number(active.stake||0)}});}
    const body=await readBody(request),stake=Number(body.stake);
    if(!Number.isInteger(stake)||stake<2||stake>50)return json({error:"Ставка має бути цілим числом від 2 до 50 UG COIN."},400);
    const debit=await db.prepare("UPDATE wallet_balances SET balance=balance-?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=? RETURNING balance").bind(stake,user.id,stake).first();
    if(!debit)return json({error:"Недостатньо UG COIN для такої ставки."},409);
    await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?, ?, ?, 'debit', ?)").bind(user.id,-stake,Number(debit.balance),"Ставка у грі «Вгадай число»").run();
    const secret=secureRandomNumber(100);let created;
    try{created=await db.prepare("INSERT INTO minigame_guess_sessions(user_id,secret_number,stake) VALUES(?,?,?)").bind(user.id,secret,stake).run();}
    catch(error){const refund=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(stake,user.id).first();await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?, ?, ?, 'credit', ?)").bind(user.id,stake,Number(refund?.balance||0),"Повернення ставки: не вдалося створити раунд").run();throw error;}
    return json({success:true,resumed:false,balance:Number(debit.balance),round:{id:Number(created.meta.last_row_id),attempts:0,attempts_left:8,stake}},201);
  }
  if(path==="/api/minigames/guess/attempt"&&method==="POST"){
    await ensureMiniGameTables(db);
    const body=await readBody(request),guess=Number(body.guess);
    if(!Number.isInteger(guess)||guess<0||guess>100)return json({error:"Введи ціле число від 0 до 100."},400);
    await ensureWalletTables(db);
    const active=await db.prepare("SELECT id,secret_number,attempts,guess_history,stake FROM minigame_guess_sessions WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT 1").bind(user.id).first();
    if(!active)return json({error:"Активного раунду немає. Запусти нову гру."},409);
    if(Number(active.attempts)>=8)return json({error:"Спроби завершилися. Запусти новий раунд."},409);
    const nextAttempt=Number(active.attempts)+1;
    const won=guess===Number(active.secret_number),finished=won||nextAttempt>=8;
    const hint=won?"Точно! Ти знайшов загадане число.":guess<Number(active.secret_number)?"Загадане число БІЛЬШЕ ↑":"Загадане число МЕНШЕ ↓";
    let history=[];try{history=JSON.parse(active.guess_history||"[]");}catch{}if(!Array.isArray(history))history=[];
    history.push({guess,hint,correct:won,attempt:nextAttempt});
    const claimed=await db.prepare("UPDATE minigame_guess_sessions SET attempts=?,guess_history=?,status=CASE WHEN secret_number=? OR ?>=8 THEN 'completed' ELSE status END,completed_at=CASE WHEN secret_number=? OR ?>=8 THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id=? AND user_id=? AND status='active' AND attempts=? RETURNING id").bind(nextAttempt,JSON.stringify(history),guess,nextAttempt,guess,nextAttempt,active.id,user.id,active.attempts).first();
    if(!claimed)return json({error:"Спроба вже обробляється. Онови гру."},409);
    let rewardXp=0,level=1,xp=0,xpRequired=150,totalXp=0,leveledUp=false;
    if(finished){
      rewardXp=won?8:3;
      const profile=await db.prepare("SELECT level,xp,total_xp FROM minigame_profiles WHERE user_id=?").bind(user.id).first();
      level=Number(profile?.level||1);xp=Number(profile?.xp||0);totalXp=Number(profile?.total_xp||0);
      xpRequired=miniGameXpRequired(level);
      if(xp+rewardXp>=xpRequired){level+=1;xp=0;leveledUp=true;}else xp+=rewardXp;
      totalXp+=rewardXp;
      await db.batch([
        db.prepare("UPDATE minigame_guess_sessions SET status='completed',completed_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='active'").bind(active.id,user.id),
        db.prepare("UPDATE minigame_profiles SET level=?,xp=?,total_xp=?,games_played=games_played+1,wins=wins+?,losses=losses+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(level,xp,totalXp,won?1:0,won?0:1,user.id)
      ]);
      await recordAdventActivity(db,user.id,"guess");
      xpRequired=miniGameXpRequired(level);
      if(won&&Number(active.stake||0)>0){const payout=Number(active.stake)*2;const credited=await db.prepare("UPDATE wallet_balances SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? RETURNING balance").bind(payout,user.id).first();await db.prepare("INSERT INTO wallet_transactions(user_id,amount,balance_after,type,reason) VALUES(?, ?, ?, 'credit', ?)").bind(user.id,payout,Number(credited?.balance||0),"Виграш у грі «Вгадай число» · виплата 2×").run();}
    }
    const wallet=await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(user.id).first();
    return json({success:true,correct:won,finished,hint,history,attempts:nextAttempt,attempts_left:Math.max(0,8-nextAttempt),reward_xp:rewardXp,level,xp,xp_required:xpRequired,total_xp:totalXp,leveled_up:leveledUp,secret_number:finished?Number(active.secret_number):null,outcome:finished?(won?"win":"loss"):null,stake:Number(active.stake||0),payout:finished&&won?Number(active.stake||0)*2:0,balance:Number(wallet?.balance||0)});
  }
  if (method === "GET" && path === "/api/wallet") {
    await ensureWalletTables(db);
    await db.prepare("INSERT OR IGNORE INTO wallet_balances (user_id, balance) VALUES (?, 0)").bind(user.id).run();
    const [wallet, history] = await Promise.all([
      db.prepare("SELECT balance, updated_at FROM wallet_balances WHERE user_id=?").bind(user.id).first(),
      db.prepare("SELECT id, amount, balance_after, type, reason, created_at FROM wallet_transactions WHERE user_id=? ORDER BY id DESC LIMIT 10").bind(user.id).all()
    ]);
    return json({ balance: wallet?.balance ?? 0, updated_at: wallet?.updated_at ?? null, transactions: history.results || [] });
  }
  if (method === "PATCH" && path === "/api/me/contact") {
    const body = await readBody(request);
    const email = safeText(body.email, 254).toLowerCase();
    const telegram = safeText(body.telegram, 100);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "Вкажи коректну електронну пошту." }, 400);
    }
    if (await db.prepare("SELECT id FROM users WHERE email=? AND id<>?").bind(email,user.id).first()) {
      return json({ error: "Акаунт із такою електронною поштою вже існує." }, 409);
    }
    try {
      await db.prepare("UPDATE users SET email=?, telegram=? WHERE id=?").bind(email,telegram || null,user.id).run();
    } catch (error) {
      return json({ error: "Не вдалося оновити контактні дані. Перевір пошту та спробуй ще раз." }, 409);
    }
    return json({ success: true, user: { id:user.id, nickname:user.nickname, game_id:user.game_id, email, telegram:telegram || null, role:user.role } });
  }
  if (path === "/api/me/preferences" && method === "PUT") {
    await ensureUserProfileTable(db);
    const body = await readBody(request), snowAmount = Number(body.snow_amount);
    if (!Number.isInteger(snowAmount) || snowAmount < 0 || snowAmount > 180) return json({ error: "Кількість сніжинок має бути від 0 до 180" }, 400);
    await db.prepare("INSERT INTO user_profiles (user_id,snow_amount,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET snow_amount=excluded.snow_amount,updated_at=CURRENT_TIMESTAMP").bind(user.id,snowAmount).run();
    return json({ success: true, snow_amount: snowAmount });
  }

  if (path === "/api/me/avatar" && (method === "PUT" || method === "DELETE")) {
    await ensureUserProfileTable(db);
    if (method === "DELETE") {
      await db.prepare("UPDATE user_profiles SET avatar_data=NULL,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.id).run();
      return json({ success: true });
    }
    const body = await readBody(request), avatarData = String(body.avatar_data || "");
    if (avatarData.length > 160000 || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatarData)) {
      return json({ error: "Некоректне зображення або завеликий файл. Вибери інше фото." }, 400);
    }
    await db.prepare("INSERT INTO user_profiles (user_id,avatar_data,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET avatar_data=excluded.avatar_data,updated_at=CURRENT_TIMESTAMP").bind(user.id,avatarData).run();
    return json({ success: true });
  }

  if (method === "POST" && path === "/api/presence") {
    await db.prepare("CREATE TABLE IF NOT EXISTS user_presence (user_id INTEGER PRIMARY KEY, last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("INSERT INTO user_presence (user_id,last_seen) VALUES (?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET last_seen=CURRENT_TIMESTAMP").bind(user.id).run();
    const onlineResult = await db.prepare("SELECT COUNT(*) AS count FROM user_presence WHERE julianday('now') - julianday(last_seen) <= (90.0 / 86400.0)").first();
    return json({ success: true, online_count: Number(onlineResult?.count || 0) });
  }
  if (method === "GET" && path === "/api/players") {
    if (!isAdmin(user)) return json({ error: "Список гравців доступний лише власнику та заступнику" }, 403);
    await ensureWalletTables(db);
    await db.prepare("CREATE TABLE IF NOT EXISTS user_profiles (user_id INTEGER PRIMARY KEY, avatar_data TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS user_presence (user_id INTEGER PRIMARY KEY, last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const result = await db.prepare(`SELECT u.id, u.nickname, u.game_id, u.telegram, u.role, u.created_at, up.avatar_data, COALESCE(wb.balance, 0) AS wallet_balance,
      CASE WHEN julianday('now') - julianday(pr.last_seen) <= (90.0 / 86400.0) THEN 1 ELSE 0 END AS is_online,
      (SELECT COUNT(*) FROM matches m WHERE (m.guest_id = u.id OR m.opponent_id = u.id) AND m.status = 'completed') AS matches,
      (SELECT COUNT(*) FROM matches m WHERE m.status = 'completed' AND ((m.guest_id = u.id AND m.guest_score > m.opponent_score) OR (m.opponent_id = u.id AND m.opponent_score > m.guest_score))) AS wins
      FROM users u LEFT JOIN user_profiles up ON up.user_id = u.id LEFT JOIN user_presence pr ON pr.user_id = u.id LEFT JOIN wallet_balances wb ON wb.user_id = u.id ORDER BY u.created_at DESC LIMIT 500`).all();
    return json({ players: result.results || [] });
  }
  if (method === "GET" && path === "/api/tournaments") {
    await ensureTournamentRegistrationTables(db);await ensureBracketTables(db);
    const result=await db.prepare(`SELECT t.*,(SELECT COUNT(*) FROM matches m WHERE m.tournament_id=t.id) AS match_count,
      CASE WHEN t.tournament_type='bracket' THEN (SELECT COUNT(*) FROM tournament_bracket_teams bt WHERE bt.tournament_id=t.id) ELSE (SELECT COUNT(*) FROM tournament_registrations r WHERE r.tournament_id=t.id) END AS registration_count,
      CASE WHEN t.tournament_type='bracket' THEN EXISTS(SELECT 1 FROM tournament_bracket_teams bt WHERE bt.tournament_id=t.id AND bt.captain_user_id=?) ELSE EXISTS(SELECT 1 FROM tournament_registrations r WHERE r.tournament_id=t.id AND r.user_id=?) END AS is_registered
      FROM tournaments t ORDER BY CASE WHEN t.status='upcoming' THEN 0 ELSE 1 END,t.scheduled_at ASC,t.created_at DESC`).bind(user.id,user.id).all();
    return json({tournaments:result.results||[]});
  }
  if(method==="POST"&&path==="/api/tournaments/bracket"){
    if(!isAdmin(user))return json({error:"Недостатньо прав доступу"},403);
    await ensureTournamentRegistrationTables(db);await ensureBracketTables(db);
    const b=await readBody(request),title=safeText(b.title,100),description=safeText(b.description,1000),scheduledAt=safeText(b.scheduled_at,40),teamSize=Number(b.team_size),capacity=Number(b.capacity),date=new Date(scheduledAt);
    if(title.length<3)return json({error:"Назва турніру має містити щонайменше 3 символи"},400);
    if(![1,2,3,4,5].includes(teamSize))return json({error:"Некоректний формат команди"},400);
    if(![4,8,16,32,64].includes(capacity))return json({error:"Кількість команд має бути 4, 8, 16, 32 або 64"},400);
    if(!scheduledAt||!Number.isFinite(date.getTime())||date.getTime()<=Date.now())return json({error:"Вкажи коректні дату й час у майбутньому."},400);
    const made=await db.prepare("INSERT INTO tournaments(title,description,status,scheduled_at,capacity,tournament_type,team_size,bracket_capacity) VALUES(?,?,'upcoming',?,?,'bracket',?,?)").bind(title,description||null,date.toISOString(),capacity,teamSize,capacity).run();
    return json({success:true,tournament:{id:made.meta.last_row_id,title,description,status:"upcoming",scheduled_at:date.toISOString(),tournament_type:"bracket",team_size:teamSize,capacity}},201);
  }
  if (method === "POST" && path === "/api/tournaments") {
    if (!isAdmin(user)) return json({ error: "Недостатньо прав доступу" }, 403);
    await ensureTournamentRegistrationTables(db);
    const body = await readBody(request), title = safeText(body.title, 100), description = safeText(body.description, 1000), scheduledAt=safeText(body.scheduled_at,40);
    const scheduledDate=new Date(scheduledAt);
    if (title.length < 3) return json({ error: "Назва турніру має містити щонайменше 3 символи" }, 400);
    if (!scheduledAt || !Number.isFinite(scheduledDate.getTime()) || scheduledDate.getTime()<=Date.now()) return json({error:"Вкажи коректні дату й час у майбутньому."},400);
    const created = await db.prepare("INSERT INTO tournaments (title, description, status, scheduled_at, capacity) VALUES (?, ?, 'upcoming', ?, 16)").bind(title, description || null, scheduledDate.toISOString()).run();
    const id = created.meta.last_row_id;
    await db.batch(Array.from({ length: 6 }, (_, i) => db.prepare("INSERT INTO matches (tournament_id, match_number) VALUES (?, ?)").bind(id, i + 1)));
    return json({ success: true, tournament: { id, title, description, status: "upcoming", scheduled_at:scheduledDate.toISOString(), capacity:16 } }, 201);
  }
  const bracketRoute=path.match(/^\/api\/tournaments\/(\d+)\/(team-register|bracket-start|rules)(?:\/(\d+))?$/);
  if(bracketRoute){
   await ensureTournamentRegistrationTables(db);await ensureBracketTables(db);const tid=Number(bracketRoute[1]),action=bracketRoute[2],rid=Number(bracketRoute[3]||0),t=await db.prepare("SELECT * FROM tournaments WHERE id=?").bind(tid).first();
   if(!t)return json({error:"Турнір не знайдено"},404);if(t.tournament_type!=="bracket")return json({error:"Ця дія доступна лише для турнірів із сіткою"},400);
   if(action==="team-register"&&method==="POST"){
    if(t.status!=="upcoming"||t.bracket_generated||(t.scheduled_at&&new Date(t.scheduled_at).getTime()<=Date.now()))return json({error:"Реєстрація на цей турнір уже закрита."},400);
    const b=await readBody(request),name=safeText(b.team_name,60),telegram=safeText(b.telegram,100),male=safeText(b.male_skin,100),female=safeText(b.female_skin,100),members=Array.isArray(b.members)?b.members:[];
    if(name.length<2||!telegram||!male||!female)return json({error:"Заповни назву команди, Telegram та обидва поля скінів. Якщо жіночий скін не використовується — постав прочерк."},400);
    if(members.length!==Number(t.team_size))return json({error:"Кількість гравців не відповідає формату турніру."},400);
    const clean=members.map(x=>({nickname:safeText(x.nickname,40),game_id:safeText(x.game_id,30)}));
    if(clean.some(x=>x.nickname.length<2||!x.game_id)||clean[0].game_id!==String(user.game_id))return json({error:"Першим учасником має бути твій акаунт. Перевір нікнейм та ігровий ID кожного гравця."},400);
    if(new Set(clean.map(x=>x.game_id)).size!==clean.length)return json({error:"У команді не можуть повторюватися ігрові ID."},400);
    if(await db.prepare("SELECT id FROM tournament_bracket_teams WHERE tournament_id=? AND captain_user_id=?").bind(tid,user.id).first())return json({error:"Ти вже зареєстрував команду на цей турнір."},409);
    if(await db.prepare("SELECT id FROM tournament_bracket_teams WHERE tournament_id=? AND team_name=? COLLATE NOCASE").bind(tid,name).first())return json({error:"Команда з такою назвою вже зареєстрована."},409);
    for(const x of clean)if(await db.prepare("SELECT id FROM tournament_bracket_members WHERE tournament_id=? AND game_id=?").bind(tid,x.game_id).first())return json({error:"Гравець з ID "+x.game_id+" уже зареєстрований у цьому турнірі."},409);
    const count=await db.prepare("SELECT COUNT(*) AS total FROM tournament_bracket_teams WHERE tournament_id=?").bind(tid).first();if(Number(count?.total||0)>=Number(t.bracket_capacity))return json({error:"Усі командні місця вже зайняті."},409);
    const made=await db.prepare("INSERT INTO tournament_bracket_teams(tournament_id,team_name,captain_user_id,telegram,male_skin,female_skin) VALUES(?,?,?,?,?,?)").bind(tid,name,user.id,telegram,male,female).run(),teamId=made.meta.last_row_id;
    await db.batch(clean.map((x,i)=>db.prepare("INSERT INTO tournament_bracket_members(tournament_id,team_id,member_order,nickname,game_id) VALUES(?,?,?,?,?)").bind(tid,teamId,i+1,x.nickname,x.game_id)));
    return json({success:true,team_id:teamId},201);
   }
   if(action==="rules"&&method==="GET"){const q=await db.prepare("SELECT id,rule_text,sort_order FROM tournament_rules WHERE tournament_id=? ORDER BY sort_order,id").bind(tid).all();return json({rules:q.results||[]});}
   if(action==="rules"&&method==="POST"){if(!isAdmin(user))return json({error:"Недостатньо прав доступу"},403);const b=await readBody(request),rule=safeText(b.rule_text,1500);if(rule.length<3)return json({error:"Правило має містити щонайменше 3 символи"},400);const q=await db.prepare("SELECT COUNT(*) AS total FROM tournament_rules WHERE tournament_id=?").bind(tid).first(),made=await db.prepare("INSERT INTO tournament_rules(tournament_id,rule_text,sort_order) VALUES(?,?,?)").bind(tid,rule,Number(q?.total||0)).run();return json({success:true,id:made.meta.last_row_id},201);}
   if(action==="rules"&&rid&&method==="PATCH"){if(!isAdmin(user))return json({error:"Недостатньо прав доступу"},403);const b=await readBody(request),rule=safeText(b.rule_text,1500);if(rule.length<3)return json({error:"Правило має містити щонайменше 3 символи"},400);const q=await db.prepare("UPDATE tournament_rules SET rule_text=? WHERE id=? AND tournament_id=?").bind(rule,rid,tid).run();if(!q.meta.changes)return json({error:"Правило не знайдено"},404);return json({success:true});}
   if(action==="rules"&&rid&&method==="DELETE"){if(!isAdmin(user))return json({error:"Недостатньо прав доступу"},403);await db.prepare("DELETE FROM tournament_rules WHERE id=? AND tournament_id=?").bind(rid,tid).run();return json({success:true});}
   if(action==="bracket-start"&&method==="POST"){
    if(!isAdmin(user))return json({error:"Недостатньо прав доступу"},403);if(t.bracket_generated)return json({error:"Сітка вже сформована."},409);
    const q=await db.prepare("SELECT id FROM tournament_bracket_teams WHERE tournament_id=? ORDER BY created_at,id").bind(tid).all(),teams=q.results||[];if(teams.length<2)return json({error:"Для запуску потрібно щонайменше дві команди."},400);
    const cap=Number(t.bracket_capacity),roundCount=Math.log2(cap),roundIds=[];
    for(let round=1;round<=roundCount;round++){const ids=[];for(let n=1;n<=cap/Math.pow(2,round);n++){const a=round===1?null:roundIds[round-2][(n-1)*2],b=round===1?null:roundIds[round-2][(n-1)*2+1],made=await db.prepare("INSERT INTO tournament_bracket_matches(tournament_id,round_number,match_number,source_a_id,source_b_id) VALUES(?,?,?,?,?)").bind(tid,round,n,a,b).run();ids.push(made.meta.last_row_id);}roundIds.push(ids);}
    for(let i=0;i<cap/2;i++){const a=teams[i*2]?.id||null,b=teams[i*2+1]?.id||null,status=(!a&&!b)?"empty":(!a||!b)?"completed":"pending";await db.prepare("UPDATE tournament_bracket_matches SET team_a_id=?,team_b_id=?,winner_team_id=?,status=? WHERE id=?").bind(a,b,(!a||!b)?(a||b||null):null,status,roundIds[0][i]).run();}
    await db.prepare("UPDATE tournaments SET bracket_generated=1,status='active' WHERE id=?").bind(tid).run();await advanceBracket(db,tid);return json({success:true,team_count:teams.length,round_count:roundCount});
   }
  }
  const tournamentMatch = path.match(/^\/api\/tournaments\/(\d+)(?:\/(roulette|exclusions|status|delete|register))?$/);
  if (tournamentMatch) {
    const tournamentId = Number(tournamentMatch[1]), action = tournamentMatch[2] || "";
    const tournament = await db.prepare("SELECT * FROM tournaments WHERE id = ?").bind(tournamentId).first();
    if (!tournament) return json({ error: "Турнір не знайдено" }, 404);
    if (!action && method === "GET") {
      await ensureTournamentRegistrationTables(db);await ensureBracketTables(db);
      if(tournament.tournament_type==="bracket"){
       const [ts,ms,bs,rs]=await Promise.all([
        db.prepare("SELECT bt.id,bt.team_name,bt.telegram,bt.male_skin,bt.female_skin,bt.created_at,u.nickname AS captain_nickname FROM tournament_bracket_teams bt JOIN users u ON u.id=bt.captain_user_id WHERE bt.tournament_id=? ORDER BY bt.created_at,bt.id").bind(tournamentId).all(),
        db.prepare("SELECT team_id,member_order,nickname,game_id FROM tournament_bracket_members WHERE tournament_id=? ORDER BY team_id,member_order").bind(tournamentId).all(),
        db.prepare("SELECT * FROM tournament_bracket_matches WHERE tournament_id=? ORDER BY round_number,match_number").bind(tournamentId).all(),
        db.prepare("SELECT id,rule_text,sort_order FROM tournament_rules WHERE tournament_id=? ORDER BY sort_order,id").bind(tournamentId).all()
       ]);
       const members=ms.results||[],teams=(ts.results||[]).map(x=>({...x,telegram:isAdmin(user)?x.telegram:null,members:members.filter(m=>Number(m.team_id)===Number(x.id))}));
       return json({tournament,teams,bracket_matches:bs.results||[],rules:rs.results||[]});
      }
      await ensureTournamentRegistrationTables(db);
      const [matches,registrations]=await Promise.all([
        db.prepare(`SELECT m.*, g.nickname AS guest_nickname, o.nickname AS opponent_nickname FROM matches m LEFT JOIN users g ON g.id=m.guest_id LEFT JOIN users o ON o.id=m.opponent_id WHERE m.tournament_id=? ORDER BY m.match_number`).bind(tournamentId).all(),
        db.prepare("SELECT r.nickname,r.game_id,CASE WHEN ? = 'owner' OR ? = 'deputy' THEN r.telegram ELSE NULL END AS telegram,r.created_at FROM tournament_registrations r WHERE r.tournament_id=? ORDER BY r.created_at ASC").bind(user.role,user.role,tournamentId).all()
      ]);
      return json({ tournament, matches: matches.results || [], registrations:registrations.results||[] });
    }
    if(action==="register"&&method==="POST"){
      await ensureTournamentRegistrationTables(db);
      if(tournament.status!=="upcoming")return json({error:"Реєстрація на цей турнір уже закрита."},400);
      if(tournament.scheduled_at&&new Date(tournament.scheduled_at).getTime()<=Date.now())return json({error:"Час реєстрації завершився."},400);
      const body=await readBody(request),nickname=safeText(body.nickname,40),gameId=safeText(body.game_id,30),telegram=safeText(body.telegram,100);
      if(nickname.length<2||!gameId||!telegram)return json({error:"Заповни нікнейм, ігровий ID та Telegram."},400);
      if(gameId!==String(user.game_id))return json({error:"Ігровий ID має збігатися з ID твого акаунта. Якщо він неправильний — зміни його в профілі."},400);
      if(await db.prepare("SELECT id FROM tournament_registrations WHERE tournament_id=? AND game_id=? AND user_id<>?").bind(tournamentId,gameId,user.id).first())return json({error:"Цей ігровий ID уже зареєстрований на турнір."},409);
      const count=await db.prepare("SELECT COUNT(*) AS total FROM tournament_registrations WHERE tournament_id=?").bind(tournamentId).first();
      const existing=await db.prepare("SELECT id FROM tournament_registrations WHERE tournament_id=? AND user_id=?").bind(tournamentId,user.id).first();
      if(!existing&&Number(count?.total||0)>=Number(tournament.capacity||16))return json({error:"Усі місця на турнір уже зайняті."},409);
      await db.prepare("INSERT INTO tournament_registrations(tournament_id,user_id,nickname,game_id,telegram) VALUES(?,?,?,?,?) ON CONFLICT(tournament_id,user_id) DO UPDATE SET nickname=excluded.nickname,game_id=excluded.game_id,telegram=excluded.telegram").bind(tournamentId,user.id,nickname,gameId,telegram).run();
      return json({success:true});
    }
    if (!isAdmin(user)) return json({ error: "Недостатньо прав доступу" }, 403);
    if (action === "delete" && method === "DELETE") {
      await db.batch([
        db.prepare("DELETE FROM match_messages WHERE match_id IN (SELECT id FROM matches WHERE tournament_id=?)").bind(tournamentId),
        db.prepare("DELETE FROM rounds WHERE match_id IN (SELECT id FROM matches WHERE tournament_id=?)").bind(tournamentId),
        db.prepare("DELETE FROM matches WHERE tournament_id=?").bind(tournamentId),
        db.prepare("DELETE FROM exclusions WHERE tournament_id=?").bind(tournamentId),
        db.prepare("DELETE FROM tournament_registrations WHERE tournament_id=?").bind(tournamentId),
        db.prepare("DELETE FROM tournament_bracket_members WHERE tournament_id=?").bind(tournamentId),
        db.prepare("DELETE FROM tournament_bracket_teams WHERE tournament_id=?").bind(tournamentId),
        db.prepare("DELETE FROM tournament_bracket_matches WHERE tournament_id=?").bind(tournamentId),
        db.prepare("DELETE FROM tournament_rules WHERE tournament_id=?").bind(tournamentId),
        db.prepare("DELETE FROM tournaments WHERE id=?").bind(tournamentId)
      ]);
      return json({ success: true });
    }
    if (action === "status" && method === "POST") {
      const body = await readBody(request), status = safeText(body.status, 20);
      if (!["upcoming", "active", "completed", "cancelled"].includes(status)) return json({ error: "Некоректний статус" }, 400);
      await db.prepare("UPDATE tournaments SET status=? WHERE id=?").bind(status, tournamentId).run();
      return json({ success: true });
    }
    if (action === "exclusions" && method === "POST") {
      const body = await readBody(request), userId = Number(body.user_id);
      if (!Number.isInteger(userId) || !await db.prepare("SELECT id FROM users WHERE id=?").bind(userId).first()) return json({ error: "Гравця не знайдено" }, 404);
      await db.prepare("INSERT OR IGNORE INTO exclusions (tournament_id,user_id) VALUES (?,?)").bind(tournamentId, userId).run();
      return json({ success: true });
    }
    if (action === "exclusions" && method === "DELETE") {
      const body = await readBody(request), userId = Number(body.user_id);
      await db.prepare("DELETE FROM exclusions WHERE tournament_id=? AND user_id=?").bind(tournamentId, userId).run();
      return json({ success: true });
    }
    if (action === "roulette" && method === "POST") {
      await ensureTournamentRegistrationTables(db);
      const body = await readBody(request), matchNumber = Number(body.match_number), guestGameId = safeText(body.guest_game_id, 30);
      if (!Number.isInteger(matchNumber) || matchNumber < 1 || matchNumber > 6) return json({ error: "Некоректний номер матчу" }, 400);
      if (!guestGameId) return json({ error: "Вкажи ігровий ID гостя" }, 400);
      const guestRows = await db.prepare("SELECT u.id,u.nickname,u.game_id FROM users u JOIN tournament_registrations r ON r.user_id=u.id WHERE r.tournament_id=? AND r.game_id=? LIMIT 2").bind(tournamentId,guestGameId).all();
      if (!guestRows.results?.length) return json({ error: "Цей гравець не зареєстрований на цей турнір." }, 404);
      if (guestRows.results.length > 1) return json({ error: "Цей ігровий ID вказаний у кількох реєстраціях." }, 409);
      const guestId = guestRows.results[0].id;
      const match = await db.prepare("SELECT id,guest_id,opponent_id FROM matches WHERE tournament_id=? AND match_number=?").bind(tournamentId, matchNumber).first();
      if (!match) return json({ error: "Матч не знайдено" }, 404);
      if(match.guest_id||match.opponent_id)return json({error:"Для цього матчу учасників уже визначено."},409);
      if(await db.prepare("SELECT id FROM matches WHERE tournament_id=? AND id<>? AND (guest_id=? OR opponent_id=?) LIMIT 1").bind(tournamentId,match.id,guestId,guestId).first())return json({error:"Цей учасник уже призначений в іншому матчі."},409);
      const candidate = await db.prepare(`SELECT u.id,u.nickname,u.game_id FROM tournament_registrations r JOIN users u ON u.id=r.user_id
        WHERE r.tournament_id=? AND u.id <> ?
        AND NOT EXISTS (SELECT 1 FROM exclusions e WHERE e.tournament_id=? AND e.user_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.tournament_id=? AND (m.guest_id=u.id OR m.opponent_id=u.id))
        ORDER BY RANDOM() LIMIT 1`).bind(tournamentId,guestId,tournamentId,tournamentId).first();
      if (!candidate) return json({ error: "Немає інших доступних учасників, зареєстрованих на цей турнір." }, 409);
      await db.prepare("UPDATE matches SET guest_id=?, opponent_id=?, status='waiting' WHERE id=?").bind(guestId, candidate.id, match.id).run();
      await db.prepare("UPDATE tournaments SET status='active' WHERE id=? AND status='upcoming'").bind(tournamentId).run();
      return json({ success: true, opponent: candidate, match_number: matchNumber });
    }
  }
  const matchRoute = path.match(/^\/api\/matches\/(\d+)(?:\/(rounds|messages))?$/);
  if (matchRoute) {
    const matchId = Number(matchRoute[1]), action = matchRoute[2] || "";
    const match = await db.prepare("SELECT * FROM matches WHERE id=?").bind(matchId).first();
    if (!match) return json({ error: "Матч не знайдено" }, 404);
    const participant = match.guest_id === user.id || match.opponent_id === user.id;
    if (!action && method === "GET") {
      const rounds = await db.prepare("SELECT r.*,u.nickname AS winner_nickname FROM rounds r LEFT JOIN users u ON u.id=r.winner_id WHERE r.match_id=? ORDER BY r.round_number").bind(matchId).all();
      return json({ match, rounds: rounds.results || [] });
    }
    if (action === "rounds" && method === "POST") {
      if (!isAdmin(user)) return json({ error: "Недостатньо прав доступу" }, 403);
      const body = await readBody(request), roundNumber = Number(body.round_number), winnerId = Number(body.winner_id);
      if (![1,2,3].includes(roundNumber) || ![match.guest_id, match.opponent_id].includes(winnerId)) return json({ error: "Некоректний номер раунду або переможець" }, 400);
      if (roundNumber === 3) {
        const scores = await db.prepare("SELECT SUM(CASE WHEN winner_id= ? THEN 1 ELSE 0 END) AS guest_wins, SUM(CASE WHEN winner_id= ? THEN 1 ELSE 0 END) AS opponent_wins FROM rounds WHERE match_id=? AND round_number<3").bind(match.guest_id, match.opponent_id, matchId).first();
        if (!scores || scores.guest_wins !== 1 || scores.opponent_wins !== 1) return json({ error: "Третій раунд можливий лише за рахунку 1:1" }, 400);
      }
      const fields = ["map_name","weapon_name","skin_name","armor_name"].map(k => safeText(body[k], 120) || null);
      await db.prepare("INSERT INTO rounds (match_id,round_number,map_name,weapon_name,skin_name,armor_name,winner_id) VALUES (?,?,?,?,?,?,?) ON CONFLICT(match_id,round_number) DO UPDATE SET map_name=excluded.map_name,weapon_name=excluded.weapon_name,skin_name=excluded.skin_name,armor_name=excluded.armor_name,winner_id=excluded.winner_id")
        .bind(matchId, roundNumber, ...fields, winnerId).run();
      const scores = await db.prepare("SELECT SUM(CASE WHEN winner_id=? THEN 1 ELSE 0 END) AS guest_score, SUM(CASE WHEN winner_id=? THEN 1 ELSE 0 END) AS opponent_score FROM rounds WHERE match_id=?").bind(match.guest_id, match.opponent_id, matchId).first();
      const complete = scores.guest_score >= 2 || scores.opponent_score >= 2;
      await db.prepare("UPDATE matches SET guest_score=?,opponent_score=?,status=? WHERE id=?").bind(scores.guest_score || 0, scores.opponent_score || 0, complete ? "completed" : "active", matchId).run();
      return json({ success: true, scores, status: complete ? "completed" : "active" });
    }
    if (action === "messages" && method === "GET") {
      if (!participant && !isAdmin(user)) return json({ error: "Цей чат доступний лише учасникам матчу та адміністрації" }, 403);
      const rows = await db.prepare("SELECT mm.id,mm.message,mm.created_at,u.id AS user_id,u.nickname FROM match_messages mm JOIN users u ON u.id=mm.user_id WHERE mm.match_id=? ORDER BY mm.id DESC LIMIT 100").bind(matchId).all();
      return json({ messages: (rows.results || []).reverse() });
    }
    if (action === "messages" && method === "POST") {
      if (!participant && !isAdmin(user)) return json({ error: "Цей чат доступний лише учасникам матчу та адміністрації" }, 403);
      const body = await readBody(request), message = safeText(body.message, 1000);
      if (!message) return json({ error: "Повідомлення порожнє" }, 400);
      await db.prepare("INSERT INTO match_messages (match_id,user_id,message) VALUES (?,?,?)").bind(matchId,user.id,message).run();
      return json({ success: true }, 201);
    }
  }
  const bracketResult=path.match(/^\/api\/bracket-matches\/(\d+)\/result$/);
  if(bracketResult&&method==="POST"){
   if(!isAdmin(user))return json({error:"Недостатньо прав доступу"},403);await ensureBracketTables(db);
   const id=Number(bracketResult[1]),b=await readBody(request),winner=Number(b.winner_team_id),m=await db.prepare("SELECT * FROM tournament_bracket_matches WHERE id=?").bind(id).first();
   if(!m)return json({error:"Матч не знайдено"},404);if(m.status==="completed")return json({error:"Результат уже зафіксований."},409);
   if(!m.team_a_id||!m.team_b_id||![Number(m.team_a_id),Number(m.team_b_id)].includes(winner))return json({error:"Обери одну з команд цього матчу як переможця."},400);
   const scoreA=winner===Number(m.team_a_id)?1:0,scoreB=winner===Number(m.team_b_id)?1:0;
   await db.prepare("UPDATE tournament_bracket_matches SET winner_team_id=?,score_a=?,score_b=?,status='completed' WHERE id=?").bind(winner,scoreA,scoreB,id).run();await advanceBracket(db,Number(m.tournament_id));return json({success:true});
  }
  if (path === "/api/resources" && method === "GET") {
    await ensureResourceDimensions(db);
    const rows = await db.prepare("SELECT id,category,name,image_url,image_width,image_height FROM resources ORDER BY category,name").all();
    return json({ resources: rows.results || [] });
  }
  if (path === "/api/resources" && method === "POST") {
    if (!isAdmin(user)) return json({ error: "Недостатньо прав доступу" }, 403);
    await ensureResourceDimensions(db);
    const body = await readBody(request), category = safeText(body.category, 20), name = safeText(body.name, 120), imageUrl = safeText(body.image_url, 1000);
    const imageWidth = Number(body.image_width ?? 64), imageHeight = Number(body.image_height ?? 64);
    if (!RESOURCE_CATEGORIES.includes(category) || !name) return json({ error: "Вкажіть коректну категорію та назву ресурсу" }, 400);
    if (!Number.isInteger(imageWidth) || imageWidth < 20 || imageWidth > 1000 || !Number.isInteger(imageHeight) || imageHeight < 20 || imageHeight > 1000) return json({ error: "Розмір зображення має бути цілим числом від 20 до 1000 px" }, 400);
    if (imageUrl && !/^https:\/\/\S+$/i.test(imageUrl)) return json({ error: "Посилання на зображення має починатися з https://" }, 400);
    const result = await db.prepare("INSERT INTO resources (category,name,image_url,image_width,image_height) VALUES (?,?,?,?,?)").bind(category,name,imageUrl || null,imageWidth,imageHeight).run();
    return json({ success: true, id: result.meta.last_row_id }, 201);
  }
  const resourceRoute = path.match(/^\/api\/resources\/(\d+)$/);
  if (resourceRoute && method === "PATCH") {
    if (!isAdmin(user)) return json({ error: "Недостатньо прав доступу" }, 403);
    await ensureResourceDimensions(db);
    const body = await readBody(request);
    const category = safeText(body.category, 20), name = safeText(body.name, 120), imageUrl = safeText(body.image_url, 1000);
    const imageWidth = Number(body.image_width ?? 64), imageHeight = Number(body.image_height ?? 64);
    if (!RESOURCE_CATEGORIES.includes(category) || !name) return json({ error: "Вкажіть коректну категорію та назву ресурсу" }, 400);
    if (!Number.isInteger(imageWidth) || imageWidth < 20 || imageWidth > 1000 || !Number.isInteger(imageHeight) || imageHeight < 20 || imageHeight > 1000) return json({ error: "Розмір зображення має бути цілим числом від 20 до 1000 px" }, 400);
    if (imageUrl && !/^https:\/\/\S+$/i.test(imageUrl)) return json({ error: "Посилання на зображення має починатися з https://" }, 400);
    const result = await db.prepare("UPDATE resources SET category=?, name=?, image_url=?, image_width=?, image_height=? WHERE id=?").bind(category, name, imageUrl || null, imageWidth, imageHeight, Number(resourceRoute[1])).run();
    if (!result.meta.changes) return json({ error: "Ресурс не знайдено" }, 404);
    return json({ success: true });
  }
  if (resourceRoute && method === "DELETE") {
    if (!isAdmin(user)) return json({ error: "Недостатньо прав доступу" }, 403);
    await db.prepare("DELETE FROM resources WHERE id=?").bind(Number(resourceRoute[1])).run();
    return json({ success: true });
  }
  if (path === "/api/admin/wallet" && method === "POST") {
    if (!isAdmin(user)) return json({ error: "Керувати UG COINS може лише власник або заступник" }, 403);
    await ensureWalletTables(db);
    const body = await readBody(request);
    const gameId = safeText(body.game_id, 30);
    const amount = Number(body.amount);
    const operation = body.operation === "debit" ? "debit" : "credit";
    const reason = safeText(body.reason, 120) || (body.all ? "Масове нарахування адміністрацією" : operation === "debit" ? "Списання адміністрацією" : "Нарахування адміністрацією");
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000000) return json({ error: "Кількість монет має бути цілим числом від 1 до 1 000 000 000" }, 400);
    if (body.all === true) {
      if (operation === "debit") return json({ error: "Масове списання вимкнене. Списувати монети можна окремо за ігровим ID." }, 400);
      const total = await db.prepare("SELECT COUNT(*) AS total FROM users WHERE role='player'").first();
      if (!total?.total) return json({ error: "У системі ще немає зареєстрованих гравців" }, 404);
      await db.batch([
        db.prepare("INSERT OR IGNORE INTO wallet_balances (user_id, balance) SELECT id, 0 FROM users WHERE role='player'"),
        db.prepare("UPDATE wallet_balances SET balance=balance+?, updated_at=CURRENT_TIMESTAMP WHERE user_id IN (SELECT id FROM users WHERE role='player')").bind(amount),
        db.prepare("INSERT INTO wallet_transactions (user_id, amount, balance_after, type, reason) SELECT u.id, ?, wb.balance, 'credit', ? FROM users u JOIN wallet_balances wb ON wb.user_id=u.id WHERE u.role='player'").bind(amount, reason)
      ]);
      return json({ success: true, all: true, players_count: total.total, amount, operation });
    }
    if (!gameId) return json({ error: "Вкажи ігровий ID гравця" }, 400);
    const targets = await db.prepare("SELECT id, nickname, game_id FROM users WHERE game_id=? LIMIT 2").bind(gameId).all();
    if (!targets.results?.length || targets.results.length > 1) return json({ error: "Гравця з таким ігровим ID не знайдено або ID неунікальний" }, 404);
    const target = targets.results[0];
    await db.prepare("INSERT OR IGNORE INTO wallet_balances (user_id, balance) VALUES (?, 0)").bind(target.id).run();
    if (operation === "debit") {
      const results = await db.batch([
        db.prepare("INSERT INTO wallet_transactions (user_id, amount, balance_after, type, reason) SELECT ?, -?, balance-?, 'debit', ? FROM wallet_balances WHERE user_id=? AND balance>=?").bind(target.id, amount, amount, reason, target.id, amount),
        db.prepare("UPDATE wallet_balances SET balance=balance-?, updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=?").bind(amount, target.id, amount)
      ]);
      if (!results[0]?.meta?.changes) return json({ error: "Недостатньо UG COINS на балансі гравця. Списання не виконано." }, 409);
    } else {
      await db.batch([
        db.prepare("UPDATE wallet_balances SET balance=balance+?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(amount, target.id),
        db.prepare("INSERT INTO wallet_transactions (user_id, amount, balance_after, type, reason) SELECT ?, ?, balance, 'credit', ? FROM wallet_balances WHERE user_id=?").bind(target.id, amount, reason, target.id)
      ]);
    }
    const wallet = await db.prepare("SELECT balance FROM wallet_balances WHERE user_id=?").bind(target.id).first();
    return json({ success: true, player: { id: target.id, nickname: target.nickname, game_id: target.game_id }, amount, operation, balance: wallet?.balance ?? 0 });
  }
  if (path === "/api/admin/players" && method === "PATCH") {
    if (user.role !== "owner") return json({ error: "Змінювати ролі може лише власник" }, 403);
    const body = await readBody(request), gameId = safeText(body.game_id, 30), role = safeText(body.role, 20);
    if (!gameId || !["player","deputy"].includes(role)) return json({ error: "Вкажи коректний ігровий ID та роль" }, 400);
    const targets = await db.prepare("SELECT id,role FROM users WHERE game_id=? LIMIT 2").bind(gameId).all();
    if (!targets.results?.length || targets.results.length > 1) return json({ error: "Користувача з таким ігровим ID не знайдено або ID неунікальний" }, 404);
    const target = targets.results[0];
    if (target.id === user.id) return json({ error: "Не можна змінити власну роль" }, 400);
    if (target.role === "owner") return json({ error: "Не можна змінювати роль власника" }, 403);
    await db.batch([
      db.prepare("UPDATE users SET role=? WHERE id=?").bind(role,target.id),
      db.prepare("DELETE FROM sessions WHERE user_id=?").bind(target.id)
    ]);
    return json({ success: true, sessions_revoked: true });
  }
  return json({ error: "Сторінку або API-метод не знайдено" }, 404);
}
export default {
  async scheduled(controller, env, ctx) {
    if(env.DB){ await ensureSupportTables(env.DB); await closeExpiredSupportTickets(env.DB); }
  },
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