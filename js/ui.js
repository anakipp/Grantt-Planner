/* =====================================================================
   ui.js — shared view state, menus, dialogs, the timeline header and
   background, zoom, filters and the render() dispatcher.
   ===================================================================== */

const left = document.getElementById("left"),
  right = document.getElementById("right"),
  scroll = document.getElementById("scroll"),
  detailsEl = document.getElementById("details");

let viewMode = "sheet";
let ZOOMS = [25, 33, 50, 67, 75, 100, 125, 150, 200, 300, 400, 600, 800];
let zoom = 100;
let dayWidth = 15;
const BASE_DAY = 15;
let selectedId = null; // the task the details pane shows
let selected = new Set(); // all selected tasks (multi-select)
let anchorId = null; // for Shift-click ranges
let selectTimer = null;
let clipboard = null;
let showWorkload = false,
  showCritical = false,
  showMinimap = false;
let ovExpanded = new Set(),
  teamExpanded = new Set();
let teamGroup = "person",
  boardGroup = "status";
let folderView = null; // folder id shown in All projects, or null for all
let lastRange = { start: 0, end: 0 };
let critSet = new Set();

/* ---------- selection ---------- */
function selectOnly(id) {
  selected = new Set(id ? [id] : []);
  selectedId = id;
  anchorId = id;
}
function clearSelection() {
  selected = new Set();
  selectedId = null;
  anchorId = null;
}
function selectedTasks() {
  return tasks().filter((t) => selected.has(t.id));
}

/* ---------- menus ---------- */
let openMenuEl = null;
function closeMenu() {
  if (openMenuEl) openMenuEl.remove();
  openMenuEl = null;
}
/** items: [{label, action, checked, disabled, sep, hint, danger, swatch}] */
function openMenu(anchor, items, opts = {}) {
  closeMenu();
  const m = document.createElement("div");
  m.className = "menu-pop";
  items.forEach((it) => {
    if (it.sep) {
      m.insertAdjacentHTML("beforeend", '<div class="menu-sep"></div>');
      return;
    }
    if (it.heading) {
      m.insertAdjacentHTML("beforeend", `<div class="menu-head">${escapeHtml(it.heading)}</div>`);
      return;
    }
    const b = document.createElement("button");
    b.className = "menu-item" + (it.danger ? " danger" : "");
    b.disabled = !!it.disabled;
    b.innerHTML = `<span class="mi-check">${it.checked ? "✓" : ""}</span>${
      it.swatch ? `<span class="mi-sw" style="background:${it.swatch}"></span>` : ""
    }<span class="mi-label">${escapeHtml(it.label)}</span>${
      it.hint ? `<span class="mi-hint">${escapeHtml(it.hint)}</span>` : ""
    }`;
    b.onclick = (e) => {
      e.stopPropagation();
      if (!it.keepOpen) closeMenu();
      it.action && it.action(e);
    };
    m.appendChild(b);
  });
  document.body.appendChild(m);
  const r = opts.point || anchor.getBoundingClientRect();
  const x = opts.point ? r.x : r.left,
    y = opts.point ? r.y : r.bottom + 4;
  m.style.left = Math.max(6, Math.min(x, window.innerWidth - m.offsetWidth - 6)) + "px";
  m.style.top = Math.max(6, Math.min(y, window.innerHeight - m.offsetHeight - 6)) + "px";
  openMenuEl = m;
  setTimeout(() => document.addEventListener("pointerdown", outsideMenu, { once: true }), 0);
}
function outsideMenu(e) {
  if (openMenuEl && openMenuEl.contains(e.target)) {
    document.addEventListener("pointerdown", outsideMenu, { once: true });
    return;
  }
  closeMenu();
}

/* ---------- dialogs ---------- */
function closeDialog() {
  document.getElementById("overlay").innerHTML = "";
  document.getElementById("overlay").classList.remove("on");
}
/** Opens a modal. body is HTML; onMount(dlgEl) wires it up. */
function openDialog(title, body, onMount, opts = {}) {
  const ov = document.getElementById("overlay");
  ov.innerHTML = `<div class="dialog ${opts.wide ? "wide" : ""}" role="dialog" aria-label="${escapeHtml(title)}">
    <div class="dlg-head"><b>${escapeHtml(title)}</b><button class="iconbtn" data-close aria-label="Close">×</button></div>
    <div class="dlg-body">${body}</div></div>`;
  ov.classList.add("on");
  const dlg = ov.querySelector(".dialog");
  ov.onclick = (e) => {
    if (e.target === ov || e.target.closest("[data-close]")) closeDialog();
  };
  if (onMount) onMount(dlg);
  const first = dlg.querySelector("input,select,textarea,button:not([data-close])");
  if (first && !opts.noFocus) first.focus();
  return dlg;
}
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add("out"), 2200);
  setTimeout(() => t.remove(), 2700);
}

/* ---------- timeline geometry ---------- */
function timelineViewWidth() {
  const leftW = left.offsetWidth || parseInt(cssVar("--left-w")) || 0;
  return Math.max(100, (scroll.clientWidth || window.innerWidth) - leftW);
}
/** Date range to draw for a list of tasks, padded and aligned to Monday. */
function extentOf(list, includeToday) {
  let s = null,
    e = null;
  list.forEach((t) => {
    if (t.start) {
      const ss = parse(t.start),
        ee = parse(t.end);
      if (s === null || ss < s) s = ss;
      if (e === null || ee > e) e = ee;
    }
  });
  if (s === null) {
    s = todayUTC;
    e = addDays(todayUTC, 30);
  }
  s = addDays(s, -3);
  e = addDays(e, 4);
  // at least a screen wide, so the chart fills the window
  const minDays = Math.ceil(timelineViewWidth() / dayWidth) + 2;
  if (days(s, e) < minDays) e = addDays(s, minDays);
  if (includeToday) {
    // Leave at least a screen of timeline on each side of today,
    // so the view can always be scrolled to put today at TODAY_AT.
    const pad = Math.ceil(timelineViewWidth() / dayWidth) + 2;
    if (addDays(todayUTC, -pad) < s) s = addDays(todayUTC, -pad);
    if (addDays(todayUTC, pad) > e) e = addDays(todayUTC, pad);
  }
  const wd = (new Date(s).getUTCDay() + 6) % 7;
  s = addDays(s, -wd);
  return { s, e };
}

/** Header: months, then weeks (W42 or dates), then day numbers when zoomed in. */
function buildHeader(start, end, xOf, p) {
  const showDays = dayWidth >= 13;
  let head = '<div class="time-head">';
  let cur = start;
  while (cur <= end) {
    const d = new Date(cur);
    const monStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const segStart = Math.max(monStart, start);
    const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    const x = xOf(segStart);
    const w = xOf(Math.min(next, addDays(end, 1))) - x;
    head += `<div class="month" style="left:${x}px;width:${w}px">${w > 40 ? MON[d.getUTCMonth()] + " " + d.getUTCFullYear() : ""}</div>`;
    cur = next;
  }
  const byNum = STATE.settings.weekLabel === "number";
  for (let t = start; t <= end; t = addDays(t, 7)) {
    const lbl = byNum ? "W" + isoWeek(t) : fmtShort(t);
    head += `<div class="wtick" style="left:${xOf(t)}px;width:${7 * dayWidth}px">${7 * dayWidth > 26 ? lbl : ""}</div>`;
  }
  if (showDays) {
    const c = p ? cal(p) : null;
    for (let t = start; t <= end; t = addDays(t, 1)) {
      const isT = t === todayUTC;
      const h = c && c.hi.get(t);
      const off = p && !isWork(p, t);
      const style = h
        ? `background:${h.kind === "holiday" ? "var(--holiday)" : h.color || "var(--highlight)"}`
        : "";
      head += `<div class="dnum ${isT ? "today-n" : ""} ${off ? "off" : ""}" data-day="${t}" style="left:${xOf(t)}px;width:${dayWidth}px;${style}">${new Date(t).getUTCDate()}</div>`;
    }
  } else if (p) {
    // still allow right-click on a day when zoomed out: invisible day cells
    for (let t = start; t <= end; t = addDays(t, 1)) {
      const h = cal(p).hi.get(t);
      if (h)
        head += `<div class="dnum" data-day="${t}" style="left:${xOf(t)}px;width:${dayWidth}px;background:${h.kind === "holiday" ? "var(--holiday)" : h.color || "var(--highlight)"}"></div>`;
    }
    head += `<div class="dhit" data-dayhit="1" style="left:0;width:${xOf(addDays(end, 1))}px"></div>`;
  }
  return head + "</div>";
}
/** Background: non-working days, holidays, highlights, week and month lines. */
function buildBg(start, end, xOf, p) {
  let bg = '<div class="bg">';
  const c = p ? cal(p) : null;
  for (let t = start; t <= end; t = addDays(t, 1)) {
    const h = c && c.hi.get(t);
    if (h && h.kind === "holiday")
      bg += `<div class="wkend holi" style="left:${xOf(t)}px;width:${dayWidth}px"></div>`;
    else if (h)
      bg += `<div class="wkend hl" style="left:${xOf(t)}px;width:${dayWidth}px;background:${h.color || "var(--highlight)"}"></div>`;
    else if (p ? !isWork(p, t) : [0, 6].includes(new Date(t).getUTCDay()))
      bg += `<div class="wkend" style="left:${xOf(t)}px;width:${dayWidth}px"></div>`;
  }
  for (let t = start; t <= end; t = addDays(t, 7))
    bg += `<div class="vline" style="left:${xOf(t)}px"></div>`;
  let cur = start;
  while (cur <= end) {
    const d = new Date(cur);
    const monStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    if (monStart >= start) bg += `<div class="vline mline" style="left:${xOf(monStart)}px"></div>`;
    cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  return bg + "</div>";
}
const todayLine = (start, end, xOf) =>
  STATE.settings.showToday && todayUTC >= start && todayUTC <= end
    ? `<div class="today" style="left:${xOf(todayUTC)}px"></div>`
    : "";

/* ---------- scrolling to today ---------- */
// Where the TODAY line lands across the visible timeline (0 = left edge, 1 = right edge).
// 0.3 shows a little of the past and mostly what's coming up.
const TODAY_AT = 0.3;
function scrollToToday() {
  const x = lastRange.xOf ? lastRange.xOf(todayUTC) : null;
  if (x === null || todayUTC < lastRange.start || todayUTC > lastRange.end) {
    scroll.scrollLeft = todayUTC > lastRange.end ? right.scrollWidth : 0;
    return;
  }
  scroll.scrollLeft = Math.max(0, x - timelineViewWidth() * TODAY_AT);
}

/* ---------- zoom ---------- */
function setZoom(z, keepDate = true) {
  const centerDay =
    keepDate && lastRange.xOf
      ? lastRange.start + ((scroll.scrollLeft + timelineViewWidth() / 2) / dayWidth) * DAY
      : null;
  zoom = z;
  dayWidth = (BASE_DAY * z) / 100;
  render();
  if (centerDay !== null && lastRange.xOf)
    scroll.scrollLeft = Math.max(0, lastRange.xOf(centerDay) - timelineViewWidth() / 2);
}
function zoomStep(dir) {
  const i = ZOOMS.indexOf(zoom);
  const ni = clamp((i < 0 ? 5 : i) + dir, 0, ZOOMS.length - 1);
  setZoom(ZOOMS[ni]);
}
function updateZoomUI() {
  document.getElementById("zoomPct").textContent = zoom + "%";
  document.getElementById("bDays").classList.toggle("on", dayWidth >= 13);
  document.getElementById("bWeeks").classList.toggle("on", dayWidth < 13);
}

/* ---------- filters ---------- */
let filter = emptyFilter();
function emptyFilter() {
  return { text: "", members: [], tags: [], from: "", to: "", status: "", priority: "" };
}
function filterActive(f = filter) {
  return !!(
    f.text ||
    f.members.length ||
    f.tags.length ||
    f.from ||
    f.to ||
    f.status ||
    f.priority
  );
}
function matchesFilter(t, f = filter) {
  if (t.summary) return false;
  if (f.text && !t.name.toLowerCase().includes(f.text.toLowerCase())) return false;
  if (f.members.length) {
    const want = new Set(f.members);
    const has = t.assignees.length ? t.assignees : ["__none"];
    if (!has.some((m) => want.has(m))) return false;
  }
  if (f.tags.length && !f.tags.some((g) => t.tags.includes(g))) return false;
  if (f.from && (!t.end || parse(t.end) < parse(f.from))) return false;
  if (f.to && (!t.start || parse(t.start) > parse(f.to))) return false;
  if (f.status === "done" && !isDone(t)) return false;
  if (f.status === "open" && isDone(t)) return false;
  if (f.status === "overdue" && !isOverdue(t)) return false;
  if (f.status === "milestone" && !t.milestone) return false;
  if (f.priority && !(t.priority >= +f.priority)) return false;
  return true;
}
function allTags() {
  const s = new Set();
  Object.values(STATE.projects).forEach((p) =>
    p.tasks.forEach((t) => t.tags.forEach((g) => s.add(g))),
  );
  return [...s].sort((a, b) => a.localeCompare(b));
}
function renderFilterBar() {
  const fb = document.getElementById("filterbar");
  document.getElementById("bFilter").classList.toggle("on", filterActive());
  if (!filterActive() || viewMode === "over") {
    fb.innerHTML = "";
    fb.classList.remove("on");
    return;
  }
  const parts = [];
  if (filter.text) parts.push(`name has “${escapeHtml(filter.text)}”`);
  if (filter.members.length)
    parts.push(
      filter.members
        .map((m) => (m === "__none" ? "Unassigned" : escapeHtml(memberName(m))))
        .join(", "),
    );
  if (filter.tags.length) parts.push("tags: " + filter.tags.map(escapeHtml).join(", "));
  if (filter.from || filter.to) parts.push(`between ${filter.from || "…"} and ${filter.to || "…"}`);
  if (filter.status) parts.push(filter.status);
  if (filter.priority) parts.push(`priority ≥ ${filter.priority}`);
  fb.innerHTML = `<span>Filtered: ${parts.join(" · ")}</span><button class="tool" id="fbEdit">Edit</button><button class="tool" id="fbClear">Clear</button>`;
  fb.classList.add("on");
  document.getElementById("fbEdit").onclick = openFilterDialog;
  document.getElementById("fbClear").onclick = () => {
    filter = emptyFilter();
    render();
  };
}

/* ---------- views ---------- */
function render() {
  closeMenu();
  if (viewMode === "sheet") renderSheet();
  else if (viewMode === "team") renderTeam();
  else if (viewMode === "board") renderBoard();
  else renderOverview();
  renderDetails();
  renderFilterBar();
  updateToolbar();
  if (viewMode === "board") {
    lastRange = { start: 0, end: 0 };
  }
  drawMinimap();
  save();
}
function afterRestore() {
  if (selectedId && !taskById(selectedId)) clearSelection();
  selected = new Set([...selected].filter((id) => taskById(id)));
  applyTheme();
  fillProjects();
  render();
}
function updateUndoButtons() {
  const u = document.getElementById("undoBtn"),
    r = document.getElementById("redoBtn");
  if (u) u.disabled = !undoStack.length;
  if (r) r.disabled = !redoStack.length;
}
function updateToolbar() {
  document.body.dataset.view = viewMode;
  document.getElementById("bSort").textContent =
    "Sort: " + (proj().sort === "date" ? "Date" : "Manual");
  document.getElementById("bCritical").classList.toggle("on", showCritical);
  document.getElementById("bWorkload").classList.toggle("on", showWorkload);
  document.getElementById("bMinimap").classList.toggle("on", showMinimap);
  updateZoomUI();
}
function fillProjects() {
  const sel = document.getElementById("projSel");
  sel.innerHTML = "";
  Object.values(STATE.projects).forEach((p) => {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.name;
    if (p.id === STATE.current) o.selected = true;
    sel.appendChild(o);
  });
  const dis = viewMode === "over" || viewMode === "team";
  sel.disabled = dis;
  document.getElementById("renameProj").disabled = dis;
}
function setView(v) {
  const changed = v !== viewMode;
  viewMode = v;
  ["Sheet", "Over", "Team", "Board"].forEach((k) =>
    document.getElementById("v" + k).classList.toggle("on", v === k.toLowerCase()),
  );
  fillProjects();
  render();
  // All projects and Team open with today near the left (see TODAY_AT).
  if (changed && (v === "over" || v === "team")) scrollToToday();
  if (changed && v === "sheet") scroll.scrollLeft = 0;
}
function openProject(pid, taskId) {
  STATE.current = pid;
  if (taskId) selectOnly(taskId);
  else clearSelection();
  setView("sheet");
  if (taskId) {
    const t = taskById(taskId);
    if (t && t.start && lastRange.xOf)
      scroll.scrollLeft = Math.max(0, lastRange.xOf(parse(t.start)) - 80);
  }
}

/* ---------- theme ---------- */
function applyTheme() {
  document.documentElement.dataset.theme = STATE.settings.dark ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    .setAttribute("content", STATE.settings.dark ? "#1d201f" : "#F6F6F3");
}

/* ---------- small shared pieces ---------- */
function memberChip(mid, big) {
  const m = memberById(mid);
  if (!m) return "";
  const shape = m.kind === "person" ? "" : " res";
  return `<span class="achip${shape}${big ? " big" : ""}" style="background:${memberColor(m)};color:${textOn(memberColor(m))}" title="${escapeHtml(m.name)}${m.kind !== "person" ? " (" + MEMBER_KINDS[m.kind] + ")" : ""}">${escapeHtml(initials(m.name))}</span>`;
}
function memberOptions(selectedIds = []) {
  const groups = {};
  STATE.members.forEach((m) => (groups[m.kind] = groups[m.kind] || []).push(m));
  return Object.keys(MEMBER_KINDS)
    .filter((k) => groups[k])
    .map(
      (k) =>
        `<optgroup label="${MEMBER_KINDS[k]}s">${groups[k]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(
            (m) =>
              `<option value="${m.id}" ${selectedIds.includes(m.id) ? "disabled" : ""}>${escapeHtml(m.name)}</option>`,
          )
          .join("")}</optgroup>`,
    )
    .join("");
}
/** Find a member by name (case-insensitive) or create one. */
function memberFor(name, kind = "person") {
  const n = name.trim();
  if (!n) return null;
  let m = STATE.members.find((x) => x.name.toLowerCase() === n.toLowerCase());
  if (!m) {
    m = newMember(n, kind);
    STATE.members.push(m);
  }
  return m;
}
function money(n) {
  const c = STATE.settings.currency || "";
  return n ? c + fmtMoney(n) : "";
}
