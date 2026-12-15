/* =====================================================================
   util.js — small helpers shared by every other file.
   Dates are stored as "YYYY-MM-DD" strings and handled as UTC
   milliseconds (so time zones and daylight saving never shift a day).
   ===================================================================== */

const DAY = 86400000;
const todayUTC = (() => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
})();

const parse = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const fmtISO = (t) => {
  const d = new Date(t);
  return (
    d.getUTCFullYear() +
    "-" +
    String(d.getUTCMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getUTCDate()).padStart(2, "0")
  );
};
const isISODate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtShort = (t) => {
  const d = new Date(t);
  return d.getUTCDate() + " " + MON[d.getUTCMonth()];
};
const fmtLong = (t) => fmtShort(t) + " " + new Date(t).getUTCFullYear();
/** Calendar days from a to b, counting both ends. */
const days = (a, b) => Math.round((b - a) / DAY) + 1;
const addDays = (t, n) => t + n * DAY;
/** ISO-8601 week number (weeks start Monday; week 1 holds the first Thursday). */
function isoWeek(t) {
  const d = new Date(t);
  const dow = (d.getUTCDay() + 6) % 7; // Mon=0
  const thu = t - dow * DAY + 3 * DAY;
  const y = new Date(thu).getUTCFullYear();
  const jan4 = Date.UTC(y, 0, 4);
  const jan4dow = (new Date(jan4).getUTCDay() + 6) % 7;
  const week1Mon = jan4 - jan4dow * DAY;
  return Math.floor((thu - week1Mon) / (7 * DAY)) + 1;
}

function cssVar(v) {
  return getComputedStyle(document.documentElement).getPropertyValue(v).trim();
}
function shade(hex, amt) {
  const c = String(hex).replace("#", "");
  const n = parseInt(c.length === 3 ? c.replace(/./g, "$&$&") : c, 16);
  let r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  r = Math.max(0, Math.min(255, r + amt));
  g = Math.max(0, Math.min(255, g + amt));
  b = Math.max(0, Math.min(255, b + amt));
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
/** Dark or white text, whichever reads better on the given background. */
function textOn(hex) {
  const c = String(hex).replace("#", "");
  const n = parseInt(c, 16);
  const r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#2a2e2c" : "#fff";
}

function escapeHtml(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}
/** Random id for projects, members, fields, folders, baselines… (tasks use t1, t2, …). */
const genId = (prefix) =>
  prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fmtNum = (n, dp = 1) => {
  if (n === null || n === undefined || n === "" || isNaN(n)) return "";
  const r = Math.round(n * 10 ** dp) / 10 ** dp;
  return String(r);
};
const fmtMoney = (n) => {
  if (!n) return "";
  return Math.round(n).toLocaleString();
};
function downloadBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10);
