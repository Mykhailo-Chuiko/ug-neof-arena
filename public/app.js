const API = "/api";
let currentUser = null;
let currentPage = "home";

const $ = id => document.getElementById(id);
const roleNames = { owner: "Власник", deputy: "Заступник", player: "Гравець" };

function toast(message) {
  const node = $("toast");
  if (!node) return;
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 2800);
}
function showRegister() {
  $("loginForm").classList.add("hidden");
  $("registerForm").classList.remove("hidden");
  $("authMessage").textContent = "";
}
function showLogin() {
  $("registerForm").classList.add("hidden");
  $("loginForm").classList.remove("hidden");
  $("authMessage").textContent = "";
}
function showApp(user) {
  currentUser = user;
  $("authScreen").classList.add("hidden");
  $("app").classList.remove("hidden");
  $("roleLabel").textContent = roleNames[user.role] || "Гравець";
  $("avatar").textContent = (user.nickname || "U").slice(0, 1).toUpperCase();
  const admin = ["owner", "deputy"].includes(user.role);
  $("adminNav").classList.toggle("hidden", !admin);
  $("createTournamentBtn").classList.toggle("hidden", !admin);
  $("profileNick").textContent = user.nickname || "Гравець";
  $("profileEmail").textContent = user.email || "";
  $("profileId").textContent = user.game_id || "—";
  $("profileTelegram").textContent = user.telegram || "—";
  $("profileRole").textContent = roleNames[user.role] || "Гравець";
  loadStatistics();
  goByName("home");
}
function showAuth() {
  currentUser = null;
  $("app").classList.add("hidden");
  $("authScreen").classList.remove("hidden");
  showLogin();
}
async function apiRequest(path, options = {}) {
  const response = await fetch(API + path, {
    credentials: "same-origin",
    ...options,
    headers: { ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Помилка запиту до сервера");
  return data;
}
$("loginFormElement").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  const email = $("loginEmail").value.trim();
  const password = $("loginPassword").value;
  $("authMessage").textContent = "";
  if (button) button.disabled = true;
  try {
    const data = await apiRequest("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    showApp(data.user);
    toast("Вхід виконано успішно.");
  } catch (error) {
    $("authMessage").textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
});
$("registerFormElement").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  const payload = {
    nickname: $("regNick").value.trim(),
    game_id: $("regGameId").value.trim(),
    email: $("regEmail").value.trim(),
    telegram: $("regTelegram").value.trim(),
    password: $("regPassword").value
  };
  $("authMessage").textContent = "";
  if (button) button.disabled = true;
  try {
    const data = await apiRequest("/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    $("registerFormElement").reset();
    showApp(data.user);
    toast("Акаунт успішно створено.");
  } catch (error) {
    $("authMessage").textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
});
async function logout() {
  try {
    await apiRequest("/logout", { method: "POST" });
    showAuth();
    toast("Ви вийшли з акаунта.");
  } catch (error) {
    toast(error.message);
  }
}
async function loadProfile() {
  try {
    const data = await apiRequest("/me");
    if (data.user) showApp(data.user);
  } catch {
    showAuth();
  }
}
async function loadStatistics() {
  try {
    const data = await apiRequest("/stats");
    $("statPlayers").textContent = data.players ?? 0;
    $("statTournaments").textContent = data.tournaments ?? 0;
    $("playerCount").textContent = (data.players ?? 0) + " ГРАВЦІВ";
  } catch (error) {
    console.error("Не вдалося завантажити статистику:", error);
  }
}
function go(page, button) {
  const target = $("page-" + page);
  if (!target) return;
  if (["control", "resources"].includes(page) && !["owner", "deputy"].includes(currentUser?.role)) {
    toast("Недостатньо прав доступу.");
    return;
  }
  document.querySelectorAll(".page").forEach(node => node.classList.remove("active"));
  target.classList.add("active");
  document.querySelectorAll(".nav button").forEach(node => node.classList.toggle("active", node.dataset.page === page));
  currentPage = page;
  const names = { home: "Головна", tournaments: "Турніри", live: "Пряма трансляція", players: "Гравці", profile: "Мій профіль", control: "Панель керування", resources: "Керування ресурсами" };
  $("pageTitle").textContent = names[page] || "UG Neof Arena";
}
function goByName(page) {
  const button = document.querySelector('[data-page="' + page + '"]');
  go(page, button);
}
function renderPlayers() {
  toast("Список гравців буде підключено до API в наступному етапі.");
}
window.showRegister = showRegister;
window.showLogin = showLogin;
window.logout = logout;
window.go = go;
window.goByName = goByName;
window.renderPlayers = renderPlayers;
window.toast = toast;

loadProfile();