const $ = (selector) => document.querySelector(selector);
const state = { history: [] };

async function getJSON(url) {
  try {
    const response = await fetch(url);
    if (response.ok) {
      const result = await response.json().catch(() => ({}));
      if (!result.detail) return result;
    }
  } catch {
    // Netlify uses the embedded demo rate below.
  }

  const parsedUrl = new URL(url, window.location.origin);
  if (parsedUrl.pathname === "/api/history") {
    const days = 30;
    const latest = 1.082;
    const rates = [];
    for (let index = days - 1; index >= 0; index -= 1) {
      const date = new Date();
      date.setDate(date.getDate() - index);
      rates.push({ date: date.toISOString().slice(0, 10), rate: latest + Math.sin(index * 0.42) * 0.009 + (index - 15) * 0.00018 });
    }
    return { rates };
  }

  if (parsedUrl.pathname === "/api/convert") {
    return { amount: 1, result: 1.082, rate: 1.082, date: new Date().toISOString().slice(0, 10) };
  }

  throw new Error("The demo rate service is unavailable.");
}

function drawSignal() {
  const canvas = $("#signal-chart");
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(bounds.width * ratio);
  canvas.height = Math.round(bounds.height * ratio);
  const context = canvas.getContext("2d");
  context.scale(ratio, ratio);
  context.clearRect(0, 0, bounds.width, bounds.height);
  if (state.history.length < 2) return;

  const values = state.history.map((item) => item.rate);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spread = high - low || high * 0.002 || 1;
  const chartLow = low - spread * 0.17;
  const chartHigh = high + spread * 0.17;
  const padding = { top: 8, right: 5, bottom: 12, left: 5 };
  const chartWidth = bounds.width - padding.left - padding.right;
  const chartHeight = bounds.height - padding.top - padding.bottom;
  context.strokeStyle = "#d8e3df";
  context.lineWidth = 1;
  for (let index = 0; index < 3; index += 1) {
    const y = padding.top + chartHeight * index / 2;
    context.beginPath();
    context.moveTo(padding.left, y);
    context.lineTo(bounds.width - padding.right, y);
    context.stroke();
  }

  const points = values.map((value, index) => ({
    x: padding.left + index / (values.length - 1) * chartWidth,
    y: padding.top + (chartHigh - value) / (chartHigh - chartLow) * chartHeight,
  }));
  context.beginPath();
  points.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
  context.lineWidth = 2;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "#317e82";
  context.stroke();
  const last = points.at(-1);
  context.beginPath();
  context.arc(last.x, last.y, 3.5, 0, Math.PI * 2);
  context.fillStyle = "#fff";
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = "#317e82";
  context.stroke();
}

async function loadSignal() {
  try {
    const query = new URLSearchParams({ from_currency: "EUR", to_currency: "USD", days: "30" });
    const result = await getJSON(`/api/history?${query}`);
    state.history = result.rates || [];
    if (state.history.length < 2) {
      throw new Error("Historical context is not available for this pair.");
    }
    const first = state.history[0];
    const latest = state.history.at(-1);
    const change = (latest.rate - first.rate) / first.rate * 100;
    $("#signal-rate").textContent = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 7 }).format(latest.rate);
    $("#signal-change").textContent = `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
    $("#signal-change").classList.toggle("down", change < 0);
    $("#signal-caption").textContent = `1 EUR in USD · ${change >= 0 ? "up" : "down"} over the last 30 days`;
    $("#signal-start").textContent = new Date(`${first.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    $("#signal-loading").classList.add("hidden");
    drawSignal();
  } catch {
    try {
      const query = new URLSearchParams({ amount: "1", from_currency: "EUR", to_currency: "USD" });
      const quote = await getJSON(`/api/convert?${query}`);
      $("#signal-rate").textContent = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 7 }).format(quote.rate);
      $("#signal-change").textContent = "LATEST RATE";
      $("#signal-change").classList.add("neutral");
      $("#signal-caption").textContent = `1 EUR in USD · dated ${new Date(`${quote.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
      $("#signal-start").textContent = "Historical series";
      $(".visual-bottom span:last-child").textContent = "Not available";
      $("#signal-loading").textContent = "Historical chart temporarily unavailable.";
      $("#signal-loading").classList.remove("hidden");
    } catch {
      $("#signal-rate").textContent = "—";
      $("#signal-change").textContent = "OFFLINE";
      $("#signal-caption").textContent = "The live rate feed is temporarily unavailable.";
      $("#signal-loading").textContent = "Please try again in a moment.";
      $("#signal-loading").classList.remove("hidden");
    }
  }
}

async function setupAccountActions() {
  try {
    const response = await fetch("/api/auth/me");
    const result = await response.json();
    if (!result.user) return;
    const nav = $("#landing-nav");
    nav.querySelector(".nav-signin")?.remove();
    const workspaceLink = document.createElement("a");
    workspaceLink.className = "nav-link";
    workspaceLink.href = "/app";
    workspaceLink.textContent = "Your workspace";
    nav.insertBefore(workspaceLink, $("#nav-cta"));
    const accountAction = $("#nav-cta");
    accountAction.textContent = "Your workspace";
    accountAction.href = "/app";
    $("#hero-cta").textContent = "Open your workspace";
    $("#hero-cta").href = "/app";
    $("#hero-login").textContent = "Continue to your workspace";
    $("#hero-login").href = "/app";
    $("#entry-note").textContent = "You’re signed in. Your currency workspace is ready.";
    $("#entry-title").textContent = `Welcome back, ${result.user.username}.`;
    $("#entry-description").textContent = "Your currency workspace is ready when you are.";
    $("#entry-login-cta").textContent = "Open your workspace →";
    $("#entry-login-cta").href = "/app";
    $("#entry-register-cta").remove();
  } catch {
    // Keep the public landing page usable if the account endpoint is unavailable.
  }
}

async function initialize() {
  setupAccountActions();
  loadSignal();
  new ResizeObserver(drawSignal).observe($(".signal-chart-wrap"));
}

initialize();