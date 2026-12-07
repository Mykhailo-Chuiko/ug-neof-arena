
const API = "/api";

const modal = document.getElementById("authModal");
const authForm = document.getElementById("authForm");
const registerFields = document.getElementById("registerFields");
const formMessage = document.getElementById("formMessage");
const submitAuth = document.getElementById("submitAuth");

let authMode = "login";
let currentUser = null;

function openModal(mode = "login") {
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  setMode(mode);
}

function closeModal() {
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  formMessage.textContent = "";
  authForm.reset();
}

function setMode(mode) {
  authMode = mode;
  const isRegister = mode === "register";

  document.getElementById("loginTab").classList.toggle("active", !isRegister);
  document.getElementById("registerTab").classList.toggle("active", isRegister);

  registerFields.hidden = !isRegister;
  registerFields.querySelectorAll("input").forEach(input => {
    input.required = isRegister;
  });

  submitAuth.textContent = isRegister ? "Створити акаунт →" : "Увійти →";
  formMessage.textContent = "";
}

document.getElementById("openLogin").addEventListener("click", () => openModal("login"));
document.getElementById("openRegister").addEventListener("click", () => openModal("register"));
document.getElementById("openRegister2").addEventListener("click", () => openModal("register"));
document.getElementById("closeModal").addEventListener("click", closeModal);

document.getElementById("loginTab").addEventListener("click", () => setMode("login"));
document.getElementById("registerTab").addEventListener("click", () => setMode("register"));

modal.addEventListener("click", event => {
  if (event.target === modal) closeModal();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeModal();
});

// Мобільне меню
document.getElementById("mobileMenu").addEventListener("click", () => {
  document.querySelector(".nav").classList.toggle("mobile-open");
});

document.querySelectorAll(".nav a").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelector(".nav").classList.remove("mobile-open");
  });
});

// Відображення користувача
function updateHeader() {
  const actions = document.querySelector(".header-actions");
  actions.innerHTML = "";

  if (currentUser) {
    const profile = document.createElement("span");
    profile.textContent = currentUser.nickname;
    profile.style.cssText = "color:#80caff;font-size:12px;font-weight:700;margin-right:8px";

    const logout = document.createElement("button");
    logout.className = "login-btn";
    logout.textContent = "Вийти";
    logout.addEventListener("click", logoutUser);

    actions.append(profile, logout);
  } else {
    const login = document.createElement("button");
    login.className = "login-btn";
    login.textContent = "Увійти";
    login.addEventListener("click", () => openModal("login"));

    const register = document.createElement("button");
    register.className = "register-btn";
    register.innerHTML = "Реєстрація <span>↗</span>";
    register.addEventListener("click", () => openModal("register"));

    actions.append(login, register);
  }
}

async function loadProfile() {
  try {
    const response = await fetch(`${API}/me`, {
      credentials: "same-origin"
    });

    if (!response.ok) {
      currentUser = null;
      updateHeader();
      return;
    }

    const data = await response.json();
    currentUser = data.user;
    updateHeader();
  } catch (error) {
    console.error("Помилка завантаження профілю:", error);
  }
}

// Реєстрація та вхід
authForm.addEventListener("submit", async event => {
  event.preventDefault();

  formMessage.textContent = "";
  submitAuth.disabled = true;
  submitAuth.textContent = "Зачекай...";

  const form = new FormData(authForm);

  const payload = {
    email: form.get("email"),
    password: form.get("password")
  };

  let endpoint = "/login";

  if (authMode === "register") {
    endpoint = "/register";
    payload.nickname = form.get("nickname");
    payload.game_id = form.get("game_id");
    payload.telegram = form.get("telegram");
  }

  try {
    const response = await fetch(`${API}${endpoint}`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Не вдалося виконати запит");
    }

    currentUser = data.user;
    updateHeader();
    closeModal();

    alert(authMode === "register"
      ? "Вітаємо в UG Neof Arena! Акаунт створено."
      : "Ви успішно увійшли!");

  } catch (error) {
    formMessage.textContent = error.message;
  } finally {
    submitAuth.disabled = false;
    submitAuth.textContent = authMode === "register"
      ? "Створити акаунт →"
      : "Увійти →";
  }
});

// Вихід
async function logoutUser() {
  try {
    const response = await fetch(`${API}/logout`, {
      method: "POST",
      credentials: "same-origin"
    });

    if (!response.ok) throw new Error("Не вдалося вийти");
    currentUser = null;
    updateHeader();
    alert("Ви вийшли з акаунта.");
  } catch (error) {
    alert(error.message);
  }
}

// Початкове завантаження
async function loadStatistics() {
  try {
    const response = await fetch(`${API}/stats`);
    if (!response.ok) return;

    const data = await response.json();
    document.getElementById("playerCount").textContent = data.players;
    document.getElementById("tournamentCount").textContent = data.tournaments;
  } catch (error) {
    console.error("Не вдалося завантажити статистику:", error);
  }
}

loadProfile();
loadStatistics();
