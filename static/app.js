const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const FLAG_BY_CURRENCY = {
  AED: "🇦🇪", AUD: "🇦🇺", BGN: "🇧🇬", BRL: "🇧🇷", CAD: "🇨🇦", CHF: "🇨🇭", CNY: "🇨🇳", CZK: "🇨🇿",
  DKK: "🇩🇰", EUR: "🇪🇺", GBP: "🇬🇧", HKD: "🇭🇰", HUF: "🇭🇺", IDR: "🇮🇩", ILS: "🇮🇱", INR: "🇮🇳",
  ISK: "🇮🇸", JPY: "🇯🇵", KRW: "🇰🇷", MXN: "🇲🇽", MYR: "🇲🇾", NOK: "🇳🇴", NZD: "🇳🇿", PHP: "🇵🇭",
  PLN: "🇵🇱", RON: "🇷🇴", SEK: "🇸🇪", SGD: "🇸🇬", THB: "🇹🇭", TRY: "🇹🇷", USD: "🇺🇸", ZAR: "🇿🇦",
};
const POPULAR = ["EUR", "GBP", "JPY", "CAD", "AUD", "CHF", "INR", "CNY"];
const DEMO_CURRENCIES = {
  AUD: "Australian Dollar", CAD: "Canadian Dollar", CHF: "Swiss Franc", CNY: "Chinese Yuan",
  DKK: "Danish Krone", EUR: "Euro", GBP: "British Pound", INR: "Indian Rupee", JPY: "Japanese Yen",
  MXN: "Mexican Peso", NOK: "Norwegian Krone", NZD: "New Zealand Dollar", PLN: "Polish Zloty",
  SEK: "Swedish Krona", SGD: "Singapore Dollar", THB: "Thai Baht", TRY: "Turkish Lira",
  USD: "United States Dollar", ZAR: "South African Rand",
};
const DEMO_RATES = {
  USD: 1, EUR: 0.926923, GBP: 0.792, JPY: 157.4, CAD: 1.39, AUD: 1.54,
  CHF: 0.798, INR: 83.5, CNY: 7.25, NZD: 1.72, SEK: 10.56, NOK: 10.84,
  DKK: 6.91, PLN: 3.93, SGD: 1.34, THB: 35.8, TRY: 34.2, MXN: 17.8, ZAR: 18.2,
};
const STORAGE = { recent: "bluebird-recent-v1", favorites: "bluebird-favorites-v1", selection: "bluebird-selection-v1" };

const state = {
  currencies: {},
  from: "",
  to: "",
  activeSide: "to",
  conversion: null,
  history: [],
  days: 30,
  recent: readStorage(STORAGE.recent, []),
  favorites: readStorage(STORAGE.favorites, []),
  showingFavorites: false,
  toastTimer: null,
  convertTimer: null,
  historyRequest: 0,
  historyCache: new Map(),
};

function readStorage(key, fallback) {
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    return Array.isArray(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

function readSelection() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE.selection));
    return stored && typeof stored === "object"
      ? { from: typeof stored.from === "string" ? stored.from : "", to: typeof stored.to === "string" ? stored.to : "" }
      : { from: "", to: "" };
  } catch {
    return { from: "", to: "" };
  }
}

function saveSelection() {
  localStorage.setItem(STORAGE.selection, JSON.stringify({ from: state.from, to: state.to }));
}

function flag(code) {
  return FLAG_BY_CURRENCY[code] || "💱";
}

function currencyName(code) {
  try {
    return new Intl.DisplayNames([navigator.language || "en"], { type: "currency" }).of(code) || code;
  } catch {
    return state.currencies[code] || code;
  }
}

function currencySymbol(code) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: code, maximumFractionDigits: 0 })
      .formatToParts(0).find((part) => part.type === "currency")?.value || code;
  } catch {
    return code;
  }
}

function formatMoney(value, currency, maximumFractionDigits = 2) {
  if (!Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits,
    }).format(value);
  } catch {
    return `${value.toLocaleString(undefined, { maximumFractionDigits })} ${currency}`;
  }
}

function formatRate(value) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(undefined, { maximumSignificantDigits: 7 }).format(value);
}

function safeDate(value, options = { month: "short", day: "numeric", year: "numeric" }) {
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(undefined, options);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

async function requestJSON(url) {
  let response;
  try {
    response = await fetch(url);
  } catch {
    // Netlify serves the frontend demo without the FastAPI endpoints.
  }
  if (response && (response.headers.get("content-type") || "").includes("application/json")) {
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.detail || `Request failed (${response.status})`);
    return payload;
  }

  const parsedUrl = new URL(url, window.location.origin);
  if (parsedUrl.pathname === "/api/currencies") return DEMO_CURRENCIES;

  if (parsedUrl.pathname === "/api/convert") {
    const amount = Number(parsedUrl.searchParams.get("amount") || 0);
    const from = parsedUrl.searchParams.get("from_currency") || "USD";
    const to = parsedUrl.searchParams.get("to_currency") || "EUR";
    const rate = (DEMO_RATES[to] || 1) / (DEMO_RATES[from] || 1);
    return { amount, result: amount * rate, rate, date: new Date().toISOString().slice(0, 10) };
  }

  if (parsedUrl.pathname === "/api/history") {
    const days = Math.max(7, Number(parsedUrl.searchParams.get("days") || 30));
    const from = parsedUrl.searchParams.get("from_currency") || "USD";
    const to = parsedUrl.searchParams.get("to_currency") || "EUR";
    const latest = (DEMO_RATES[to] || 1) / (DEMO_RATES[from] || 1);
    const rates = [];
    for (let index = days - 1; index >= 0; index -= 1) {
      const date = new Date();
      date.setDate(date.getDate() - index);
      const drift = 1 + Math.sin(index * 0.48) * 0.012 + (index - days / 2) * 0.00008;
      rates.push({ date: date.toISOString().slice(0, 10), rate: latest * drift });
    }
    return { rates };
  }

  throw new Error("The demo data service is unavailable.");
}

function updateCurrencyDisplay() {
  $("#from-code").textContent = state.from || "Choose";
  $("#to-code").textContent = state.to || "Choose";
  $("#from-flag").textContent = state.from ? flag(state.from) : "";
  $("#to-flag").textContent = state.to ? flag(state.to) : "";
  $("#send-symbol").textContent = state.from ? currencySymbol(state.from) : "•";
  $("#receive-symbol").textContent = state.to ? currencySymbol(state.to) : "•";
  updateFavoriteButton();
  document.title = state.from && state.to
    ? `1 ${state.from} to ${state.to} | Bluebird Currency`
    : "Choose currencies | Bluebird Currency";
  saveSelection();
}

function setStatus(message, live = false) {
  $("#status-text").textContent = message;
  $(".status-dot").classList.toggle("is-live", live);
}

function renderCurrencyChoices(query = "") {
  const list = $("#currency-list");
  const normalized = query.trim().toLowerCase();
  const matches = Object.entries(state.currencies)
    .filter(([code]) => !normalized || code.toLowerCase().includes(normalized) || currencyName(code).toLowerCase().includes(normalized))
    .sort(([codeA], [codeB]) => {
      const countryA = currencyName(codeA);
      const countryB = currencyName(codeB);
      return countryA.localeCompare(countryB, undefined, { sensitivity: "base" }) || codeA.localeCompare(codeB);
    });

  if (!matches.length) {
    list.innerHTML = '<p class="no-results">No matching currencies. Try a code like USD or JPY.</p>';
    return;
  }

  list.innerHTML = matches.map(([code, name]) => {
    const selected = code === state[state.activeSide];
    return `<button class="currency-option" type="button" role="option" aria-selected="${selected}" data-code="${code}">
      <span class="pill-flag" aria-hidden="true">${flag(code)}</span><span class="currency-option-copy"><span class="currency-option-code">${code}</span><span class="currency-option-name">${escapeHTML(currencyName(code))}</span></span>${selected ? '<span class="currency-option-check" aria-hidden="true">✓</span>' : ""}
    </button>`;
  }).join("");
}

function renderDialogPopular() {
  $("#dialog-popular").innerHTML = POPULAR
    .filter((code) => state.currencies[code])
    .map((code) => `<button type="button" data-code="${code}">${flag(code)} ${code}</button>`).join("");
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function openCurrencyDialog(side) {
  state.activeSide = side;
  $("#currency-search").value = "";
  renderCurrencyChoices();
  $("#currency-dialog").showModal();
  $("#currency-search").focus();
  $("#from-trigger").setAttribute("aria-expanded", String(side === "from"));
  $("#to-trigger").setAttribute("aria-expanded", String(side === "to"));
}

function closeCurrencyDialog() {
  $("#currency-dialog").close();
  $("#from-trigger").setAttribute("aria-expanded", "false");
  $("#to-trigger").setAttribute("aria-expanded", "false");
}

function chooseCurrency(code) {
  if (!state.currencies[code]) return;
  state[state.activeSide] = code;
  closeCurrencyDialog();
  updateCurrencyDisplay();
  refreshConversion();
  loadHistory();
}

function adjustedResult() {
  if (!state.conversion) return null;
  const feeActive = $("#fee-toggle").checked;
  const fee = feeActive ? Math.max(0, Math.min(20, Number($("#fee-input").value) || 0)) : 0;
  return state.conversion.result * (1 - fee / 100);
}

function renderConversion() {
  if (!state.conversion) return;
  const net = adjustedResult();
  const fee = $("#fee-toggle").checked ? Math.max(0, Number($("#fee-input").value) || 0) : 0;
  $("#result-output").textContent = formatMoney(net, state.to, 2);
  $("#rate-line").textContent = `1 ${state.from} = ${formatRate(state.conversion.rate)} ${state.to}${fee > 0 ? ` · ${fee}% fee included` : ""}`;
  $("#quote-date").textContent = `Rate ${safeDate(state.conversion.date, { month: "short", day: "numeric" })}`;
  $("#chart-current").textContent = formatRate(state.conversion.rate);
  $("#chart-caption").textContent = `1 ${state.from} in ${state.to}`;
  document.querySelector("#history-chart").setAttribute("aria-label", `Rate history for ${state.from} to ${state.to}`);
}

function updateChartChange() {
  const badge = $("#chart-change");
  if (state.history.length < 2) {
    badge.textContent = "—";
    badge.classList.remove("down");
    return;
  }
  const first = state.history[0].rate;
  const last = state.history[state.history.length - 1].rate;
  const change = ((last - first) / first) * 100;
  badge.textContent = `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
  badge.classList.toggle("down", change < 0);
}

function addRecent() {
  if (!state.conversion) return;
  const entry = {
    from: state.from,
    to: state.to,
    amount: state.conversion.amount,
    result: adjustedResult(),
    date: state.conversion.date,
  };
  state.recent = [entry, ...state.recent.filter((item) => item.from !== entry.from || item.to !== entry.to)].slice(0, 5);
  localStorage.setItem(STORAGE.recent, JSON.stringify(state.recent));
  renderRecent();
}

async function refreshConversion({ record = false } = {}) {
  if (!state.from || !state.to) {
    state.conversion = null;
    $("#result-output").textContent = "Choose currencies";
    $("#rate-line").textContent = "Choose a sending and receiving currency";
    $("#chart-current").textContent = "—";
    $("#chart-loading").classList.remove("hidden");
    $("#chart-loading").textContent = "Choose both currencies to view the rate history.";
    setStatus("Choose currencies");
    return;
  }
  const amount = Number($("#amount-input").value);
  if (!Number.isFinite(amount) || amount <= 0) {
    state.conversion = null;
    $("#result-output").textContent = "Enter an amount";
    $("#rate-line").textContent = "Enter an amount greater than zero";
    return;
  }
  if (amount > 1_000_000_000_000) {
    showToast("Please enter an amount below 1 trillion.");
    return;
  }

  const params = new URLSearchParams({ amount: String(amount), from_currency: state.from, to_currency: state.to });
  const button = $(".convert-button");
  button.disabled = true;
  try {
    state.conversion = await requestJSON(`/api/convert?${params}`);
    renderConversion();
    setStatus("Rates up to date", true);
    if (record) addRecent();
  } catch (error) {
    state.conversion = null;
    $("#result-output").textContent = "Unavailable";
    $("#rate-line").textContent = "Could not reach the rate provider";
    setStatus("Rates unavailable");
    showToast(error.message || "Could not load the latest rate.");
  } finally {
    button.disabled = false;
  }
}

function scheduleConversion() {
  clearTimeout(state.convertTimer);
  state.convertTimer = setTimeout(() => refreshConversion(), 120);
}

async function loadHistory() {
  const requestId = ++state.historyRequest;
  const canvas = $("#history-chart");
  if (!state.from || !state.to) {
    state.history = [];
    $("#chart-loading").classList.remove("hidden");
    $("#chart-loading").textContent = "Choose both currencies to view the rate history.";
    drawChart();
    canvas.setAttribute("aria-label", "Choose currencies to view exchange rate history");
    return;
  }
  const cacheKey = `${state.from}:${state.to}:${state.days}`;
  const cached = state.historyCache.get(cacheKey);

  if (cached) {
    state.history = cached;
    $("#chart-loading").classList.toggle("hidden", state.history.length > 0);
    $("#chart-loading").textContent = "No history available for this pair.";
    updateChartChange();
    drawChart();
  } else {
    $("#chart-loading").classList.remove("hidden");
    $("#chart-loading").textContent = "Loading rate history…";
  }

  const params = new URLSearchParams({ from_currency: state.from, to_currency: state.to, days: String(state.days) });
  try {
    const result = await requestJSON(`/api/history?${params}`);
    if (requestId !== state.historyRequest) return;
    state.history = result.rates || [];
    state.historyCache.set(cacheKey, state.history);
    $("#chart-loading").classList.toggle("hidden", state.history.length > 0);
    $("#chart-loading").textContent = "No history available for this pair.";
    updateChartChange();
    drawChart();
  } catch (error) {
    if (requestId !== state.historyRequest) return;
    if (!cached) {
      state.history = [];
      $("#chart-loading").classList.remove("hidden");
      $("#chart-loading").textContent = "History could not be loaded.";
      drawChart();
    }
  }
  canvas.setAttribute("aria-label", `Rate history for ${state.from} to ${state.to}`);
}

function drawChart(highlightIndex = -1) {
  const canvas = $("#history-chart");
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  const context = canvas.getContext("2d");
  context.scale(ratio, ratio);
  context.clearRect(0, 0, rect.width, rect.height);
  if (state.history.length < 2) return;

  const values = state.history.map((item) => item.rate);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || max * 0.002 || 1;
  const low = min - spread * 0.18;
  const high = max + spread * 0.18;
  const pad = { top: 18, right: 10, bottom: 28, left: 10 };
  const plotWidth = rect.width - pad.left - pad.right;
  const plotHeight = rect.height - pad.top - pad.bottom;
  const point = (index) => ({
    x: pad.left + (index / (values.length - 1)) * plotWidth,
    y: pad.top + ((high - values[index]) / (high - low)) * plotHeight,
  });

  context.font = "10px DM Sans, sans-serif";
  context.textBaseline = "middle";
  context.lineWidth = 1;

  for (let index = 0; index < 5; index += 1) {
    const y = pad.top + (plotHeight * index) / 4;
    const depth = index === 4 ? 0 : 5;
    context.beginPath();
    context.moveTo(pad.left - depth, y);
    context.lineTo(rect.width - pad.right - depth, y);
    context.strokeStyle = index === 4 ? "rgba(132, 191, 177, .28)" : "rgba(132, 191, 177, .12)";
    context.stroke();
  }

  for (let index = 0; index < 7; index += 1) {
    const x = pad.left + (plotWidth * index) / 6;
    context.beginPath();
    context.moveTo(x, pad.top);
    context.lineTo(x - 6, rect.height - pad.bottom);
    context.strokeStyle = "rgba(132, 191, 177, .07)";
    context.stroke();
  }

  const points = values.map((_, index) => point(index));
  const depthOffset = 7;
  const fill = context.createLinearGradient(0, pad.top, 0, rect.height - pad.bottom);
  fill.addColorStop(0, "rgba(60, 223, 184, .46)");
  fill.addColorStop(0.62, "rgba(35, 178, 154, .16)");
  fill.addColorStop(1, "rgba(35, 178, 154, 0)");

  context.beginPath();
  context.moveTo(points[0].x, rect.height - pad.bottom);
  points.forEach((current) => context.lineTo(current.x, current.y));
  context.lineTo(points.at(-1).x, rect.height - pad.bottom);
  context.closePath();
  context.fillStyle = fill;
  context.fill();

  context.save();
  context.globalAlpha = 0.24;
  context.beginPath();
  points.forEach((current, index) => {
    if (index === 0) context.moveTo(current.x - depthOffset, current.y + depthOffset);
    else context.lineTo(current.x - depthOffset, current.y + depthOffset);
  });
  context.strokeStyle = "#58c6ad";
  context.lineWidth = 5;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.stroke();
  context.restore();

  context.beginPath();
  points.forEach((current, index) => {
    if (index === 0) context.moveTo(current.x, current.y);
    else context.lineTo(current.x, current.y);
  });
  context.shadowColor = "rgba(69, 226, 190, .55)";
  context.shadowBlur = 10;
  context.strokeStyle = "#63dec0";
  context.lineWidth = 2.5;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.stroke();
  context.shadowBlur = 0;

  context.fillStyle = "#91b1ad";
  context.textAlign = "left";
  context.fillText(safeDate(state.history[0].date, { month: "short", day: "numeric" }), pad.left, rect.height - 9);
  context.textAlign = "right";
  context.fillText(safeDate(state.history.at(-1).date, { month: "short", day: "numeric" }), rect.width - pad.right, rect.height - 9);

  if (highlightIndex >= 0 && points[highlightIndex]) {
    const active = points[highlightIndex];
    context.beginPath();
    context.moveTo(active.x, active.y);
    context.lineTo(active.x, rect.height - pad.bottom);
    context.setLineDash([3, 4]);
    context.strokeStyle = "rgba(160, 219, 205, .42)";
    context.lineWidth = 1;
    context.stroke();
    context.setLineDash([]);

    context.beginPath();
    context.arc(active.x, active.y, 6, 0, Math.PI * 2);
    context.fillStyle = "#102f3a";
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = "#63dec0";
    context.stroke();
  }
}

function renderPopular() {
  const container = $("#popular-currencies");
  if (state.showingFavorites) {
    container.innerHTML = state.favorites.length
      ? state.favorites.map((pair) => currencyPill(pair.to, `${pair.from} → ${pair.to}`, `${currencyName(pair.from)} pair`, pair)).join("")
      : '<p class="empty-state">No saved pairs yet. Save a pair from the converter.</p>';
    return;
  }
  const codes = POPULAR.filter((code) => code !== state.from && state.currencies[code]).slice(0, 4);
  container.innerHTML = codes.map((code) => currencyPill(code, code, currencyName(code))).join("");
}

function currencyPill(code, shortName, longName, pair = null) {
  const from = pair?.from || state.from;
  const to = pair?.to || code;
  return `<button class="currency-pill" type="button" data-from="${escapeHTML(from)}" data-to="${escapeHTML(to)}" aria-label="Convert ${escapeHTML(from)} to ${escapeHTML(to)}">
    <span class="pill-flag" aria-hidden="true">${flag(code)}</span><span><span class="pill-code">${escapeHTML(shortName)}</span><span class="pill-name">${escapeHTML(longName)}</span></span>
  </button>`;
}

function renderRecent() {
  const container = $("#recent-list");
  if (!state.recent.length) {
    container.innerHTML = '<p class="empty-state">Your recent pairs will show up here.</p>';
    return;
  }
  container.innerHTML = state.recent.map((item) => `<button class="recent-row" type="button" data-from="${escapeHTML(item.from)}" data-to="${escapeHTML(item.to)}" data-amount="${Number(item.amount)}">
    <span class="pair-token">${escapeHTML(item.from)} → ${escapeHTML(item.to)}</span><span class="recent-detail"><span class="recent-pair">${escapeHTML(currencyName(item.from))} to ${escapeHTML(currencyName(item.to))}</span><span class="recent-amount">${formatMoney(item.amount, item.from)} → ${formatMoney(item.result, item.to)}</span></span><span class="recent-date">${escapeHTML(safeDate(item.date, { month: "short", day: "numeric" }))}</span>
  </button>`).join("");
}

function isFavorite(from = state.from, to = state.to) {
  return state.favorites.some((pair) => pair.from === from && pair.to === to);
}

function updateFavoriteButton() {
  const button = $("#favorite-button");
  const active = isFavorite();
  button.setAttribute("aria-pressed", String(active));
  button.innerHTML = `<span aria-hidden="true">${active ? "★" : "☆"}</span> ${active ? "Saved pair" : "Save pair"}`;
}

function toggleFavorite() {
  if (isFavorite()) {
    state.favorites = state.favorites.filter((pair) => pair.from !== state.from || pair.to !== state.to);
    showToast("Pair removed from your saved list.");
  } else {
    state.favorites = [{ from: state.from, to: state.to }, ...state.favorites].slice(0, 8);
    showToast("Pair saved on this device.");
  }
  localStorage.setItem(STORAGE.favorites, JSON.stringify(state.favorites));
  updateFavoriteButton();
  if (state.showingFavorites) renderPopular();
}

async function copyResult() {
  if (!state.conversion) {
    showToast("Convert an amount first.");
    return;
  }
  const value = `${formatMoney(Number($("#amount-input").value), state.from)} = ${formatMoney(adjustedResult(), state.to)} (1 ${state.from} = ${formatRate(state.conversion.rate)} ${state.to})`;
  try {
    await navigator.clipboard.writeText(value);
    showToast("Conversion copied to clipboard.");
  } catch {
    const field = document.createElement("textarea");
    field.value = value;
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    showToast(copied ? "Conversion copied to clipboard." : "Clipboard access is unavailable.");
  }
}

function exportHistory() {
  if (!state.history.length) {
    showToast("There is no rate history to export yet.");
    return;
  }
  const rows = [["date", `rate_${state.from}_${state.to}`], ...state.history.map((item) => [item.date, item.rate])];
  const csv = rows.map((row) => row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `bluebird-${state.from.toLowerCase()}-${state.to.toLowerCase()}-${state.days}d.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Rate history exported.");
}

function attachEvents() {
  $("#from-trigger").addEventListener("click", () => openCurrencyDialog("from"));
  $("#to-trigger").addEventListener("click", () => openCurrencyDialog("to"));
  $("#dialog-close").addEventListener("click", closeCurrencyDialog);
  $("#currency-dialog").addEventListener("click", (event) => {
    if (event.target === $("#currency-dialog")) closeCurrencyDialog();
  });
  $("#currency-list").addEventListener("click", (event) => {
    const option = event.target.closest("[data-code]");
    if (option) chooseCurrency(option.dataset.code);
  });
  $("#dialog-popular").addEventListener("click", (event) => {
    const option = event.target.closest("[data-code]");
    if (option) chooseCurrency(option.dataset.code);
  });
  $("#currency-search").addEventListener("input", (event) => renderCurrencyChoices(event.target.value));
  $("#swap-button").addEventListener("click", () => {
    [state.from, state.to] = [state.to, state.from];
    updateCurrencyDisplay();
    refreshConversion();
    loadHistory();
  });
  $("#amount-input").addEventListener("input", scheduleConversion);
  $("#converter-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    await refreshConversion({ record: true });
  });
  $("#fee-toggle").addEventListener("change", (event) => {
    $("#fee-input").disabled = !event.target.checked;
    renderConversion();
  });
  $("#fee-input").addEventListener("input", renderConversion);
  $("#favorite-button").addEventListener("click", toggleFavorite);
  $("#copy-button").addEventListener("click", copyResult);
  $("#export-button").addEventListener("click", exportHistory);
  $("#show-favorites").addEventListener("click", () => {
    state.showingFavorites = !state.showingFavorites;
    $("#show-favorites").innerHTML = state.showingFavorites ? 'Popular currencies <span aria-hidden="true">→</span>' : 'Your saved pairs <span aria-hidden="true">→</span>';
    renderPopular();
  });
  $("#popular-currencies").addEventListener("click", (event) => {
    const button = event.target.closest("[data-to]");
    if (!button) return;
    state.to = button.dataset.to;
    if (!state.from) {
      updateCurrencyDisplay();
      openCurrencyDialog("from");
    } else {
      state.from = button.dataset.from;
      updateCurrencyDisplay();
      refreshConversion();
      loadHistory();
      document.querySelector(".converter-panel").scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
  $("#recent-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-amount]");
    if (!button) return;
    state.from = button.dataset.from;
    state.to = button.dataset.to;
    $("#amount-input").value = button.dataset.amount;
    updateCurrencyDisplay();
    refreshConversion();
    loadHistory();
  });
  $("#clear-recent").addEventListener("click", () => {
    state.recent = [];
    localStorage.setItem(STORAGE.recent, "[]");
    renderRecent();
    showToast("Recent conversions cleared.");
  });
  $$(".range-tabs button").forEach((button) => button.addEventListener("click", () => {
    state.days = Number(button.dataset.days);
    $$(".range-tabs button").forEach((tab) => tab.setAttribute("aria-pressed", String(tab === button)));
    loadHistory();
  }));
  $("#refresh-button").addEventListener("click", async () => {
    const button = $("#refresh-button");
    button.classList.add("spinning");
    await Promise.all([refreshConversion(), loadHistory()]);
    button.classList.remove("spinning");
  });
  $("#about-button").addEventListener("click", () => $("#info-dialog").showModal());
  $(".info-close").addEventListener("click", () => $("#info-dialog").close());
  $("#info-dialog").addEventListener("click", (event) => {
    if (event.target === $("#info-dialog")) $("#info-dialog").close();
  });

  const canvas = $("#history-chart");
  canvas.addEventListener("pointermove", (event) => {
    if (state.history.length < 2) return;
    const rect = canvas.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left - 8) / (rect.width - 16)));
    const index = Math.round(fraction * (state.history.length - 1));
    drawChart(index);
    const point = state.history[index];
    const tooltip = $("#chart-tooltip");
    tooltip.textContent = `${safeDate(point.date)} · ${formatRate(point.rate)} ${state.to}`;
    tooltip.style.display = "block";
    tooltip.style.left = `${Math.max(4, Math.min(rect.width - tooltip.offsetWidth - 4, event.clientX - rect.left + 10))}px`;
    tooltip.style.top = `${Math.max(2, event.clientY - rect.top - 27)}px`;
  });
  canvas.addEventListener("pointerleave", () => {
    $("#chart-tooltip").style.display = "none";
    drawChart();
  });
  new ResizeObserver(() => drawChart()).observe($("#chart-wrap"));
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && $("#currency-dialog").open) closeCurrencyDialog();
  });
}

async function initialize() {
  const today = new Date();
  const selection = readSelection();
  $("#today-label").textContent = today.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
  attachEvents();
  renderRecent();
  try {
    state.currencies = await requestJSON("/api/currencies");
    state.from = state.currencies[selection.from] ? selection.from : "";
    state.to = state.currencies[selection.to] ? selection.to : "";
    updateCurrencyDisplay();
    renderDialogPopular();
    renderPopular();
    renderRecent();
    await Promise.all([refreshConversion(), loadHistory()]);
  } catch (error) {
    setStatus("Connection issue");
    $("#rate-line").textContent = "Could not connect. Check your internet connection and refresh.";
    $("#result-output").textContent = "Unavailable";
    $("#chart-loading").textContent = "Rate history is unavailable.";
    showToast(error.message || "Could not load supported currencies.");
  }
}

initialize();