/* =====================================================================
   state.js — the data model and everything computed from it.

   STATE = {
     projects: { [id]: Project },  // key order = order shown in All projects
     current:  id of the open project,
     members:  [Member],           // people and resources (roles, vendors…)
     fields:   [Field],            // custom field definitions
     folders:  [Folder],           // groups of projects for All projects
     templates:[Template],
     settings: {...}
   }
   Project = { id, name, color?, tasks:[Task], workdays:[0..6], holidays:[],
               baselines:[], activeBaseline, columns:{}, segments:[], sort }
   Task = { id, name, level, summary, collapsed, progress, start, end,
            deps:[taskId], depInfo:{[taskId]:{type:"FS"|"SS", lag}},
            assignees:[memberId], hours, fixedCost, priority, risk,
            tags:[], custom:{}, milestone, color }
   Tasks are a flat list; `level` gives the nesting (0 = section/phase,
   1+ = tasks and subtasks). A task with deeper rows right below it is a
   parent ("summary") and its dates, progress, hours and cost roll up.
   ===================================================================== */

const KEY = "schedule_sheet_v2";
const MAX_LEVEL = 4;
const PHASE_VARS = ["--c0", "--c1", "--c2", "--c3"];
const PROJ_COLORS = ["#5B7B8A", "#A6855B", "#6E7F5B", "#8A6E7B", "#7E6E55", "#4E6A6F"];
const PERSON_COLORS = [
  "#5B7B8A",
  "#946B4A",
  "#6E7F5B",
  "#8A6E7B",
  "#4E6A6F",
  "#A6855B",
  "#7E6E86",
  "#5E7A55",
];
const DEFAULT_PALETTE = [
  "#5B7B8A",
  "#4A78C2",
  "#3E9BB5",
  "#4E9A6E",
  "#6E7F5B",
  "#9AA14B",
  "#D2A23A",
  "#A6855B",
  "#C9733E",
  "#B23A2E",
  "#B54F7B",
  "#8A6E7B",
  "#7056A8",
  "#4E6A6F",
  "#3A3F3B",
];
const MEMBER_KINDS = {
  person: "Person",
  role: "Role",
  team: "Team",
  vendor: "Vendor",
  equipment: "Equipment",
};
const FIELD_TYPES = {
  text: "Text",
  dropdown: "Dropdown list",
  number: "Decimal number",
  integer: "Integer number",
  currency: "Currency",
  percent: "Percentage",
  checkbox: "Checkbox",
};
const DEFAULT_COLUMNS = {
  assignee: true,
  hours: false,
  cost: false,
  start: true,
  dur: true,
  end: true,
  pct: true,
  pred: false,
  priority: false,
  risk: false,
  tags: false,
};
const DEFAULT_SETTINGS = () => ({
  colorMode: "phase", // "phase" (minimal, default) or "status"
  statusColors: { scheduled: "#4A78C2", overdue: "#B23A2E", done: "#4E9A6E" },
  palette: DEFAULT_PALETTE.slice(),
  keepLag: true, // moving a task moves the tasks that depend on it
  showToday: true,
  weekLabel: "number", // "number" (W42) or "date" (14 Oct)
  dark: false,
  currency: "",
  logo: null, // data URL used in image / PDF exports
});

let UID = 1;
const uid = () => "t" + UID++;
function T(name, level, opts = {}) {
  return Object.assign(
    {
      id: uid(),
      name,
      level,
      summary: false,
      collapsed: false,
      progress: 0,
      start: null,
      end: null,
      deps: [],
      depInfo: {},
      assignees: [],
      hours: null,
      fixedCost: null,
      priority: null,
      risk: null,
      tags: [],
      custom: {},
      milestone: false,
      color: null,
    },
    opts,
  );
}
function newProject(name, tasks) {
  return normalizeProject({ id: genId("p"), name, tasks: tasks || [] });
}

function seed() {
  UID = 1;
  const p = {
    id: "p_start",
    name: "My first project",
    tasks: [
      T("01-Phase", 0, { summary: true }),
      T("First task", 1, { start: fmtISO(todayUTC), end: fmtISO(addDays(todayUTC, 4)) }),
    ],
  };
  return normalize({ projects: { [p.id]: p }, current: "p_start" });
}

/* ---------- loading & migrating saved data ---------- */
function normalizeProject(p) {
  if (!Array.isArray(p.tasks)) p.tasks = [];
  if (!Array.isArray(p.workdays)) p.workdays = [1, 2, 3, 4, 5];
  if (!Array.isArray(p.holidays)) p.holidays = [];
  if (!Array.isArray(p.baselines)) p.baselines = [];
  if (p.activeBaseline === undefined) p.activeBaseline = null;
  p.columns = Object.assign({}, DEFAULT_COLUMNS, p.columns || {});
  if (!Array.isArray(p.segments)) p.segments = [];
  if (!p.sort) p.sort = "manual";
  return p;
}
function normalizeTask(t) {
  if (!Array.isArray(t.deps)) t.deps = [];
  if (!t.depInfo || typeof t.depInfo !== "object") t.depInfo = {};
  if (!Array.isArray(t.assignees)) t.assignees = [];
  if (!Array.isArray(t.tags)) t.tags = [];
  if (!t.custom || typeof t.custom !== "object") t.custom = {};
  if (t.level === undefined) t.level = t.summary ? 0 : 1;
  for (const k of ["hours", "fixedCost", "priority", "risk", "color"])
    if (t[k] === undefined) t[k] = null;
  if (t.milestone === undefined) t.milestone = false;
  if (t.progress === undefined || t.progress === null) t.progress = 0;
  if (t.collapsed === undefined) t.collapsed = false;
  return t;
}
/** Fill in anything older saved data lacks, and keep task ids unique. */
function normalize(s) {
  if (!s.members) s.members = [];
  if (!s.fields) s.fields = [];
  if (!s.folders) s.folders = [];
  if (!s.templates) s.templates = [];
  s.settings = Object.assign(DEFAULT_SETTINGS(), s.settings || {});
  s.settings.statusColors = Object.assign(
    DEFAULT_SETTINGS().statusColors,
    s.settings.statusColors || {},
  );
  if (!Array.isArray(s.settings.palette) || s.settings.palette.length !== 15)
    s.settings.palette = DEFAULT_PALETTE.slice();
  let max = UID - 1;
  Object.values(s.projects).forEach((p) => {
    normalizeProject(p);
    p.tasks.forEach((t) => {
      normalizeTask(t);
      // older versions stored a single assignee name
      if (t.assignee && !t.assignees.length) {
        let m = s.members.find((x) => x.name === t.assignee);
        if (!m) {
          m = newMember(t.assignee, "person");
          s.members.push(m);
        }
        t.assignees = [m.id];
      }
      const n = parseInt(String(t.id).replace("t", ""));
      if (n > max) max = n;
    });
  });
  s.templates.forEach((tp) =>
    (tp.tasks || []).forEach((t) => {
      const n = parseInt(String(t.id).replace("t", ""));
      if (n > max) max = n;
    }),
  );
  UID = max + 1;
  if (!s.projects[s.current]) s.current = Object.keys(s.projects)[0];
  Object.values(s.projects).forEach((p) => refreshStructure(p));
  return s;
}
function newMember(name, kind) {
  return { id: genId("m"), name, kind: kind || "person", rate: 0, capacity: 8, timeOff: [] };
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      UID = 1;
      return normalize(JSON.parse(raw));
    }
  } catch (e) {
    console.error(e);
  }
  return seed();
}

let STATE = load();
const proj = () => STATE.projects[STATE.current];
const tasks = () => proj().tasks;
const indexOf = (id) => tasks().findIndex((t) => t.id === id);
const taskById = (id, p = proj()) => p.tasks.find((t) => t.id === id);
const memberById = (id) => STATE.members.find((m) => m.id === id);
const memberName = (id) => (memberById(id) || {}).name || "?";
function personColor(name) {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length];
}
/** A member's own color if they picked one, else a steady color from their name. */
function memberColor(m) {
  return (m && m.color) || personColor(m ? m.name : "");
}
function initials(name) {
  const w = String(name).trim().split(/\s+/);
  return (w.length > 1 ? w[0][0] + w[1][0] : String(name).slice(0, 2)).toUpperCase();
}
function projColor(p, pi) {
  if (pi === undefined) pi = Object.keys(STATE.projects).indexOf(p.id);
  return p.color || PROJ_COLORS[pi % PROJ_COLORS.length];
}

/* ---------- structure: nesting, parents ---------- */
function descendantsIn(arr, i) {
  const lvl = arr[i].level;
  const out = [];
  for (let j = i + 1; j < arr.length; j++) {
    if (arr[j].level <= lvl) break;
    out.push(j);
  }
  return out;
}
const descendants = (i) => descendantsIn(tasks(), i);
function parentIndexIn(arr, i) {
  for (let j = i - 1; j >= 0; j--) if (arr[j].level < arr[i].level) return j;
  return -1;
}
/** Re-derive which rows are parents. Sections (level 0) are always parents. */
function refreshStructure(p) {
  const arr = p.tasks;
  for (let i = 0; i < arr.length; i++) {
    const t = arr[i];
    const hasKids = i + 1 < arr.length && arr[i + 1].level > t.level;
    t.summary = t.level === 0 || hasKids;
    if (t.summary) t.milestone = false;
  }
}
const isLeaf = (t) => !t.summary;
function leafTasks(p) {
  return p.tasks.filter((t) => !t.summary);
}

/* ---------- working days & holidays ---------- */
const calCache = new WeakMap();
function cal(p) {
  let c = calCache.get(p);
  const sig = JSON.stringify([p.workdays, p.holidays]);
  if (c && c.sig === sig) return c;
  const off = new Set();
  const hi = new Map();
  p.holidays.forEach((h) => {
    if (!isISODate(h.start)) return;
    const s = parse(h.start),
      e = isISODate(h.end) ? parse(h.end) : s;
    for (let t = s; t <= e; t = addDays(t, 1)) {
      if (h.kind === "holiday") off.add(t);
      hi.set(t, h);
    }
  });
  c = { sig, work: new Set(p.workdays), off, hi };
  calCache.set(p, c);
  return c;
}
function isWork(p, t) {
  const c = cal(p);
  if (!c.work.size) return true;
  return c.work.has(new Date(t).getUTCDay()) && !c.off.has(t);
}
function nextWork(p, t) {
  for (let k = 0; k < 400 && !isWork(p, t); k++) t = addDays(t, 1);
  return t;
}
function prevWork(p, t) {
  for (let k = 0; k < 400 && !isWork(p, t); k++) t = addDays(t, -1);
  return t;
}
/** Move n working days from t (t itself counts as day 0). */
function addWork(p, t, n) {
  const step = n >= 0 ? 1 : -1;
  let left = Math.abs(n),
    guard = 0;
  while (left > 0 && guard++ < 5000) {
    t = addDays(t, step);
    if (isWork(p, t)) left--;
  }
  return t;
}
/** Working days in [a, b], both ends included. */
function workCount(p, a, b) {
  if (b < a) return 0;
  let n = 0;
  for (let t = a; t <= b; t = addDays(t, 1)) if (isWork(p, t)) n++;
  return n;
}
function durationOf(p, t) {
  if (!t.start || !t.end) return 0;
  if (t.milestone) return 0;
  return Math.max(1, workCount(p, parse(t.start), parse(t.end)));
}

/* ---------- editing helpers (dates, progress) ---------- */
// Changing Start moves the task and keeps its length; changing End changes its length.
function setStart(t, v, p = proj()) {
  if (!v) return;
  if (t.milestone) {
    t.start = t.end = v;
    return;
  }
  const len = t.start && t.end ? durationOf(p, t) : 1;
  t.start = v;
  t.end = fmtISO(addWork(p, nextWork(p, parse(v)), Math.max(1, len) - 1));
  if (parse(t.end) < parse(t.start)) t.end = t.start;
}
function setEnd(t, v) {
  if (!v) return;
  if (t.milestone) {
    t.start = t.end = v;
    return;
  }
  if (!t.start || parse(v) < parse(t.start)) t.start = v;
  t.end = v;
}
function setDuration(t, n, p = proj()) {
  n = Math.max(1, Math.round(+n || 0));
  if (!t.start) t.start = fmtISO(todayUTC);
  if (t.milestone) t.milestone = false;
  t.end = fmtISO(addWork(p, nextWork(p, parse(t.start)), n - 1));
}
function setProgress(t, v) {
  t.progress = clamp(Math.round(+v || 0), 0, 100);
}
function shiftTask(t, n) {
  if (!t.start) return;
  t.start = fmtISO(addDays(parse(t.start), n));
  t.end = fmtISO(addDays(parse(t.end), n));
}

/* ---------- roll-ups: parents get dates, progress, hours, cost ---------- */
function taskCost(t) {
  let c = +t.fixedCost || 0;
  if (t.hours && t.assignees.length) {
    const share = t.hours / t.assignees.length;
    t.assignees.forEach((mid) => {
      const m = memberById(mid);
      if (m && m.rate) c += share * m.rate;
    });
  }
  return c;
}
function recompute(p = proj()) {
  refreshStructure(p);
  const arr = p.tasks;
  arr.forEach((t) => {
    if (t.milestone && t.start) t.end = t.start;
    if (!t.summary) {
      t._cost = taskCost(t);
      t._hours = +t.hours || 0;
    }
  });
  for (let i = arr.length - 1; i >= 0; i--) {
    const t = arr[i];
    if (!t.summary) continue;
    let s = null,
      e = null,
      w = 0,
      wp = 0,
      h = 0,
      c = 0;
    descendantsIn(arr, i).forEach((j) => {
      const k = arr[j];
      if (k.summary) return;
      h += k._hours;
      c += k._cost;
      if (!k.start) return;
      const ss = parse(k.start),
        ee = parse(k.end);
      if (s === null || ss < s) s = ss;
      if (e === null || ee > e) e = ee;
      const d = Math.max(1, durationOf(p, k));
      w += d;
      wp += d * (k.progress || 0);
    });
    t.start = s !== null ? fmtISO(s) : null;
    t.end = e !== null ? fmtISO(e) : null;
    t.progress = w ? Math.round(wp / w) : 0;
    t._hours = h;
    t._cost = c;
  }
}
const isOverdue = (t) => !t.summary && t.end && parse(t.end) < todayUTC && (t.progress || 0) < 100;
const isDone = (t) => (t.progress || 0) >= 100;
function projectProgress(p) {
  let w = 0,
    wp = 0;
  leafTasks(p).forEach((t) => {
    if (!t.start) return;
    const d = Math.max(1, durationOf(p, t));
    w += d;
    wp += d * (t.progress || 0);
  });
  return w ? wp / w : 0;
}
/** Expected % complete on `day` if every task progressed evenly over its working days. */
function expectedProgress(p, day = todayUTC, dates = null) {
  let w = 0,
    we = 0;
  leafTasks(p).forEach((t) => {
    const st = dates ? dates[t.id] && dates[t.id][0] : t.start;
    const en = dates ? dates[t.id] && dates[t.id][1] : t.end;
    if (!st || !en) return;
    const s = parse(st),
      e = parse(en);
    const d = Math.max(1, workCount(p, s, e));
    w += d;
    if (day >= e) we += d * 100;
    else if (day >= s) we += workCount(p, s, day) * 100;
  });
  return w ? we / w : 0;
}
function projectStatus(p) {
  const leaves = leafTasks(p).filter((t) => t.start);
  if (!leaves.length) return { label: "No dates", cls: "" };
  const act = projectProgress(p),
    exp = expectedProgress(p);
  if (act >= 100) return { label: "Done", cls: "done", act, exp };
  const diff = act - exp;
  if (diff > 5) return { label: "Ahead", cls: "ahead", act, exp };
  if (diff < -5) return { label: "Delayed", cls: "delayed", act, exp };
  return { label: "On time", cls: "ontime", act, exp };
}

/* ---------- dependencies ---------- */
function linksOf(t) {
  return t.deps.map((pid) => ({
    pid,
    type: (t.depInfo[pid] && t.depInfo[pid].type) || "FS",
    lag: +((t.depInfo[pid] && t.depInfo[pid].lag) || 0),
  }));
}
function addLink(succ, predId, type = "FS", lag = 0) {
  if (succ.id === predId) return false;
  if (succ.deps.includes(predId)) return false;
  if (predecessorChainHas(predId, succ.id)) return false; // would make a loop
  succ.deps.push(predId);
  if (type !== "FS" || lag) succ.depInfo[predId] = { type, lag };
  return true;
}
function removeLink(succ, predId) {
  succ.deps = succ.deps.filter((d) => d !== predId);
  delete succ.depInfo[predId];
}
/** True if `taskId` (directly or indirectly) depends on `targetId`. */
function predecessorChainHas(taskId, targetId, p = proj()) {
  const byId = Object.fromEntries(p.tasks.map((t) => [t.id, t]));
  const seen = new Set();
  const stack = [taskId];
  while (stack.length) {
    const cur = byId[stack.pop()];
    if (!cur) continue;
    for (const d of cur.deps) {
      if (d === targetId) return true;
      if (!seen.has(d)) {
        seen.add(d);
        stack.push(d);
      }
    }
  }
  return false;
}
/** All tasks that depend on any of `ids`, directly or through others. */
function successorsOf(ids, p = proj()) {
  const start = new Set(ids);
  const out = new Set();
  let frontier = new Set(ids);
  while (frontier.size) {
    const next = new Set();
    p.tasks.forEach((t) => {
      if (start.has(t.id) || out.has(t.id)) return;
      if (t.deps.some((d) => frontier.has(d))) {
        out.add(t.id);
        next.add(t.id);
      }
    });
    frontier = next;
  }
  return [...out];
}
/** Earliest allowed start for t from its links, or null. */
function earliestStart(p, t, byId) {
  let earliest = null;
  linksOf(t).forEach(({ pid, type, lag }) => {
    const pr = byId[pid];
    if (!pr || pr.summary || !pr.start) return;
    let e;
    if (type === "SS") e = addWork(p, nextWork(p, parse(pr.start)), lag);
    else e = addWork(p, nextWork(p, addDays(parse(pr.end), 1)), lag);
    if (earliest === null || e > earliest) earliest = e;
  });
  return earliest;
}
/** Push tasks later where a link says they can't start yet. With tight=true,
    also pull them earlier so they start as soon as their links allow. */
function autoSchedule(p = proj(), tight = false) {
  const arr = p.tasks;
  const byId = Object.fromEntries(arr.map((t) => [t.id, t]));
  for (let iter = 0; iter < arr.length * 3 + 5; iter++) {
    let changed = false;
    arr.forEach((t) => {
      if (t.summary || !t.start || !t.deps.length) return;
      const earliest = earliestStart(p, t, byId);
      if (earliest === null) return;
      const st = parse(t.start);
      if (st < earliest || (tight && st > earliest)) {
        const dur = durationOf(p, t);
        t.start = fmtISO(earliest);
        t.end = t.milestone ? t.start : fmtISO(addWork(p, earliest, Math.max(1, dur) - 1));
        changed = true;
      }
    });
    if (!changed) break;
  }
}

/* ---------- critical path ---------- */
/** Ids of tasks with no slack: delaying any of them delays the project end. */
function criticalTasks(p = proj()) {
  const leaves = leafTasks(p).filter((t) => t.start);
  if (!leaves.length) return new Set();
  let minS = Infinity,
    maxE = -Infinity;
  leaves.forEach((t) => {
    minS = Math.min(minS, parse(t.start));
    maxE = Math.max(maxE, parse(t.end));
  });
  // index every working day so gaps over weekends/holidays don't count as slack
  const idx = new Map();
  let k = 0;
  for (let d = addDays(minS, -1); d <= addDays(maxE, 1); d = addDays(d, 1)) {
    if (isWork(p, d)) k++;
    idx.set(d, k);
  }
  const wi = (d) => idx.get(d) ?? 0;
  const byId = Object.fromEntries(leaves.map((t) => [t.id, t]));
  const succ = new Map(leaves.map((t) => [t.id, []]));
  leaves.forEach((t) =>
    linksOf(t).forEach((l) => {
      if (byId[l.pid]) succ.get(l.pid).push({ s: t, type: l.type, lag: l.lag });
    }),
  );
  const ES = (t) => wi(nextWork(p, parse(t.start)));
  const EF = (t) => wi(parse(t.end));
  const end = Math.max(...leaves.map(EF));
  const LF = new Map();
  const memo = (t, depth = 0) => {
    if (LF.has(t.id)) return LF.get(t.id);
    if (depth > 500) return end;
    let lf = end;
    for (const { s, type, lag } of succ.get(t.id)) {
      const lsS = memo(s, depth + 1) - (EF(s) - ES(s));
      const cand = type === "SS" ? lsS - lag + (EF(t) - ES(t)) : lsS - 1 - lag;
      lf = Math.min(lf, cand);
    }
    LF.set(t.id, lf);
    return lf;
  };
  const out = new Set();
  leaves.forEach((t) => {
    if (memo(t) - EF(t) <= 0) out.add(t.id);
  });
  return out;
}

/* ---------- workload (hours per member per day) ---------- */
function inTimeOff(m, d) {
  return (m.timeOff || []).some(
    (o) => isISODate(o.start) && parse(o.start) <= d && d <= parse(o.end || o.start),
  );
}
/** Map memberId -> Map(dayUTC -> hours), across all projects (or the given ones). */
function workload(projects = Object.values(STATE.projects)) {
  const out = new Map();
  projects.forEach((p) =>
    leafTasks(p).forEach((t) => {
      if (!t.start || !t.hours || !t.assignees.length) return;
      const s = parse(t.start),
        e = parse(t.end);
      t.assignees.forEach((mid) => {
        const m = memberById(mid);
        if (!m) return;
        const daysList = [];
        for (let d = s; d <= e; d = addDays(d, 1))
          if (isWork(p, d) && !inTimeOff(m, d)) daysList.push(d);
        if (!daysList.length) return;
        const per = t.hours / t.assignees.length / daysList.length;
        let mm = out.get(mid);
        if (!mm) out.set(mid, (mm = new Map()));
        daysList.forEach((d) => mm.set(d, (mm.get(d) || 0) + per));
      });
    }),
  );
  return out;
}

/* ---------- colors ---------- */
function sectionIndexOf(arr, i) {
  let c = -1;
  for (let j = 0; j <= i; j++) if (arr[j].level === 0) c++;
  return Math.max(0, c);
}
function sectionOf(arr, i) {
  for (let j = i; j >= 0; j--) if (arr[j].level === 0) return arr[j];
  return null;
}
/** Bar color: the task's own color, else status or phase color (Options › Bar colors). */
function barColor(p, t, i) {
  if (t.color) return t.color;
  const st = STATE.settings;
  if (st.colorMode === "status") {
    if (isDone(t)) return st.statusColors.done;
    if (isOverdue(t)) return st.statusColors.overdue;
    return st.statusColors.scheduled;
  }
  const sec = sectionOf(p.tasks, i);
  if (sec && sec.color) return sec.color;
  return cssVar(PHASE_VARS[sectionIndexOf(p.tasks, i) % PHASE_VARS.length]);
}

/* ---------- undo / redo ---------- */
// save() runs after every render. If the data changed since the last save, the
// previous copy goes on the undo stack. While dragging, history is "held" so a
// whole drag becomes one undo step.
const HISTORY_MAX = 50;
let undoStack = [],
  redoStack = [],
  lastSaved = null,
  holdBase = null;
const snapshot = () =>
  JSON.stringify(
    {
      projects: STATE.projects,
      members: STATE.members,
      fields: STATE.fields,
      folders: STATE.folders,
      templates: STATE.templates,
    },
    (k, v) => (k[0] === "_" ? undefined : v),
  );
function save() {
  const snap = snapshot();
  if (lastSaved !== null && snap !== lastSaved && holdBase === null) {
    undoStack.push(lastSaved);
    if (undoStack.length > HISTORY_MAX) undoStack.shift();
    redoStack = [];
  }
  lastSaved = snap;
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(STATE, (k, v) => (k[0] === "_" ? undefined : v)),
    );
  } catch (e) {
    console.error(e);
  }
  if (typeof updateUndoButtons === "function") updateUndoButtons();
}
function holdHistory() {
  if (holdBase === null) holdBase = lastSaved;
}
function releaseHistory() {
  if (holdBase === null) return;
  const base = holdBase;
  holdBase = null;
  if (base !== lastSaved) {
    undoStack.push(base);
    if (undoStack.length > HISTORY_MAX) undoStack.shift();
    redoStack = [];
  }
  if (typeof updateUndoButtons === "function") updateUndoButtons();
}
function restoreSnapshot(snap) {
  const s = JSON.parse(snap);
  Object.assign(STATE, s);
  Object.values(STATE.projects).forEach(normalizeProject);
  if (!STATE.projects[STATE.current]) STATE.current = Object.keys(STATE.projects)[0];
  lastSaved = snap; // so save() doesn't record the restore as a new change
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(lastSaved);
  restoreSnapshot(undoStack.pop());
  afterRestore();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(lastSaved);
  restoreSnapshot(redoStack.pop());
  afterRestore();
}

/* ---------- copying tasks / projects ---------- */
/** Deep-copy tasks with fresh ids; links inside the copied set are kept. */
function cloneTasks(list, shiftDays = 0) {
  const map = {};
  const out = list.map((t) => {
    const c = JSON.parse(JSON.stringify(t, (k, v) => (k[0] === "_" ? undefined : v)));
    c.id = uid();
    map[t.id] = c.id;
    if (shiftDays && c.start) shiftTask(c, shiftDays);
    return c;
  });
  out.forEach((c) => {
    c.deps = c.deps.filter((d) => map[d]).map((d) => map[d]);
    const info = {};
    Object.entries(c.depInfo || {}).forEach(([k, v]) => {
      if (map[k]) info[map[k]] = v;
    });
    c.depInfo = info;
  });
  return out;
}
function projectStart(p) {
  let s = null;
  p.tasks.forEach((t) => {
    if (t.start && !t.summary) {
      const v = parse(t.start);
      if (s === null || v < s) s = v;
    }
  });
  return s;
}
function copyProject(p, name, startISO) {
  const s0 = projectStart(p);
  const shift = startISO && s0 !== null ? Math.round((parse(startISO) - s0) / DAY) : 0;
  const c = JSON.parse(JSON.stringify(p, (k, v) => (k[0] === "_" ? undefined : v)));
  c.id = genId("p");
  c.name = name;
  c.tasks = cloneTasks(p.tasks, shift);
  c.baselines = [];
  c.activeBaseline = null;
  c.holidays = (c.holidays || []).map((h) => Object.assign({}, h));
  return normalizeProject(c);
}
