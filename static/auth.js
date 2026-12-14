const $ = (selector) => document.querySelector(selector);
const authMessage = $("#auth-message");

function showMessage(message, type = "success") {
  authMessage.textContent = message;
  authMessage.classList.toggle("error", type === "error");
  authMessage.hidden = false;
}

async function authRequest(path, payload) {
  let response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });
  } catch {
    // Netlify does not run the FastAPI account endpoints.
  }
  if (response && (response.headers.get("content-type") || "").includes("application/json")) {
    const result = await response.json();
    if (!response.ok) {
      const detail = Array.isArray(result.detail) ? result.detail[0]?.msg : result.detail;
      throw new Error(detail || "Something went wrong. Please try again.");
    }
    return result;
  }

  if (path.endsWith("/register")) {
    const demoUser = { username: payload.username, email: payload.email };
    localStorage.setItem("bluebird-demo-user", JSON.stringify(demoUser));
    localStorage.removeItem("bluebird-demo-session");
    return { user: demoUser };
  }

  if (path.endsWith("/login")) {
    const stored = JSON.parse(localStorage.getItem("bluebird-demo-user") || "null");
    const identifier = payload.identifier.trim().toLowerCase();
    if (stored && identifier !== stored.username.toLowerCase() && identifier !== stored.email.toLowerCase()) {
      throw new Error("In this frontend demo, sign in with the account you created here.");
    }
    if (!stored) {
      localStorage.setItem("bluebird-demo-user", JSON.stringify({ username: "Guest", email: "guest@example.com" }));
    }
    localStorage.setItem("bluebird-demo-session", "1");
    return { user: JSON.parse(localStorage.getItem("bluebird-demo-user")) };
  }

  throw new Error("Account service unavailable.");
}

function setBusy(form, busy, label) {
  const button = form.querySelector(".auth-submit");
  button.disabled = busy;
  button.querySelector("span:first-child").textContent = busy ? label : button.dataset.defaultLabel;
}

function showPassword(button) {
  const input = document.getElementById(button.dataset.togglePassword);
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  button.textContent = visible ? "Hide" : "Show";
  button.setAttribute("aria-label", `${visible ? "Hide" : "Show"} ${input.id.includes("confirm") ? "confirmation " : ""}password`);
}

function updatePasswordStrength(value) {
  const fill = $("#strength-fill");
  const label = $("#strength-label");
  if (!fill || !label) return;
  const checks = [value.length >= 10, /[a-z]/i.test(value), /\d/.test(value), /[^\p{L}\p{N}]/u.test(value)];
  const score = checks.filter(Boolean).length;
  const labels = ["Use 10 or more characters", "Getting there", "A good start", "Strong password", "Excellent password"];
  const colors = ["#d7c8ba", "#c98e69", "#bc9c54", "#6eaa89", "#317e82"];
  fill.style.width = `${score * 25}%`;
  fill.style.backgroundColor = colors[score];
  label.textContent = labels[score];
}

async function redirectIfSignedIn() {
  try {
    const response = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (response.ok) {
      const result = await response.json();
      if (result.user) window.location.replace("/app");
      return;
    }
  } catch {
    // Keep the form usable while the session check is unavailable.
  }
  if (localStorage.getItem("bluebird-demo-session") === "1") window.location.replace("/app");
}

function setupRegister() {
  const form = $("#register-form");
  const password = $("#register-password");
  const confirm = $("#register-confirm");
  if (!form) return;
  const submit = form.querySelector(".auth-submit");
  submit.dataset.defaultLabel = "Create account";
  password.addEventListener("input", () => updatePasswordStrength(password.value));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    authMessage.hidden = true;
    if (password.value !== confirm.value) {
      showMessage("Those passwords do not match yet.", "error");
      confirm.focus();
      return;
    }
    if (!form.reportValidity()) return;
    setBusy(form, true, "Creating account…");
    try {
      const payload = {
        username: $("#register-username").value.trim(),
        email: $("#register-email").value.trim(),
        password: password.value,
      };
      await authRequest("/api/auth/register", payload);
      window.location.assign("/login?created=1");
    } catch (error) {
      showMessage(error.message, "error");
      setBusy(form, false);
    }
  });
}

function setupLogin() {
  const form = $("#login-form");
  if (!form) return;
  const submit = form.querySelector(".auth-submit");
  submit.dataset.defaultLabel = "Sign in";
  if (new URLSearchParams(window.location.search).get("created") === "1") {
    showMessage("Your account is ready. Sign in to continue.");
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    authMessage.hidden = true;
    if (!form.reportValidity()) return;
    setBusy(form, true, "Signing in…");
    try {
      await authRequest("/api/auth/login", {
        identifier: $("#login-identifier").value.trim(),
        password: $("#login-password").value,
      });
      window.location.assign("/app");
    } catch (error) {
      showMessage(error.message, "error");
      setBusy(form, false);
    }
  });
}

async function setupDashboardAccount() {
  const nav = $("#auth-nav");
  if (!nav) return;
  let user = null;
  try {
    const response = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (response.ok) {
      const result = await response.json();
      user = result.user || null;
    }
  } catch {
    // Frontend demo session uses local storage below.
  }
  if (!user && localStorage.getItem("bluebird-demo-session") === "1") {
    user = JSON.parse(localStorage.getItem("bluebird-demo-user") || "null") || { username: "Guest" };
  }
  if (!user) return;

    const greeting = document.createElement("span");
    greeting.className = "account-greeting";
    greeting.textContent = `Hi, ${user.username}`;
    const logout = document.createElement("button");
    logout.className = "account-link account-logout";
    logout.type = "button";
    logout.textContent = "Sign out";
    logout.addEventListener("click", async () => {
      logout.disabled = true;
      try {
        await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
      } finally {
        localStorage.removeItem("bluebird-demo-session");
        window.location.assign("/");
      }
    });
    nav.replaceChildren(greeting, logout);
}

document.querySelectorAll("[data-toggle-password]").forEach((button) => {
  button.addEventListener("click", () => showPassword(button));
});

if (document.body.dataset.authPage === "register") setupRegister();
if (document.body.dataset.authPage === "login") setupLogin();
if (document.body.dataset.authPage) redirectIfSignedIn();
setupDashboardAccount();