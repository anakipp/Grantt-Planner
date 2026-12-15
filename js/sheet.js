/* =====================================================================
   sheet.js — the Sheet (Gantt) view of one project: task list on the
   left, bars on the right, and everything you can click or drag there.
   ===================================================================== */

let MM = { bars: [], rows: 0, width: 0 }; // what the minimap draws

/* ---------- columns ---------- */
const COLS = [
  { key: "assignee", label: "Assignee", w: 96 },
  { key: "hours", label: "Hours", w: 46 },
  { key: "cost", label: "Cost", w: 62 },
  { key: "start", label: "Start", w: 56 },
  { key: "dur", label: "Dur", w: 38 },
  { key: "end", label: "Due", w: 56 },
  { key: "pct", label: "%", w: 40 },
  { key: "pred", label: "Pred", w: 64 },
  { key: "priority", label: "Pri", w: 30 },
  { key: "risk", label: "Risk", w: 34 },
  { key: "tags", label: "Tags", w: 90 },
];
const narrow = () => window.innerWidth <= 740;
function visibleCols(p = proj()) {
  const cols = COLS.filter((c) => p.columns[c.key]);
  STATE.fields.forEach((f) => {
    if (p.columns["f:" + f.id]) cols.push({ key: "f:" + f.id, label: f.name, w: 80, field: f });
  });
  // On phones only Dur and % stay as columns (people show as a chip by the name);
  // the details pane still has everything else.
  if (narrow()) return cols.filter((c) => ["dur", "pct"].includes(c.key));
  return cols;
}
const NUM_W = 28;
const nameW = () => (narrow() ? 160 : 230);
function leftWidth(p = proj()) {
  return NUM_W + nameW() + visibleCols(p).reduce((a, c) => a + c.w, 0) + 6;
}

/* ---------- which rows to show ---------- */
/** Flat list of {kind:"task", t, i} and {kind:"add", sec} rows, after filter, sort and collapse. */
function displayRows(p = proj()) {
  const arr = p.tasks;
  let keep = null;
  if (filterActive()) {
    keep = new Set();
    arr.forEach((t, i) => {
      if (!matchesFilter(t)) return;
      keep.add(i);
      let k = i;
      while ((k = parentIndexIn(arr, k)) >= 0) keep.add(k);
    });
  }
  // build a tree so we can sort siblings by date (view only, stored order is untouched)
  const root = { children: [] };
  const stack = [{ node: root, level: -1 }];
  arr.forEach((t, i) => {
    const node = { t, i, children: [] };
    while (stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ node, level: t.level });
  });
  const byDate = p.sort === "date";
  const out = [];
  const walk = (nodes, hidden) => {
    let list = nodes;
    if (byDate)
      list = nodes.slice().sort((a, b) => {
        if (a.t.level === 0 || b.t.level === 0) return 0;
        const as = a.t.start ? parse(a.t.start) : Infinity,
          bs = b.t.start ? parse(b.t.start) : Infinity;
        return as - bs || a.i - b.i;
      });
    list.forEach((n) => {
      if (keep && !keep.has(n.i)) return;
      if (!hidden) out.push({ kind: "task", t: n.t, i: n.i });
      walk(n.children, hidden || (n.t.summary && n.t.collapsed && !keep));
      if (!hidden && n.t.level === 0 && !keep) out.push({ kind: "add", sec: n.t, i: n.i });
    });
  };
  walk(root.children, false);
  return out;
}

/* ---------- cells ---------- */
function predText(t, p = proj()) {
  return linksOf(t)
    .map((l) => {
      const n = p.tasks.findIndex((x) => x.id === l.pid) + 1;
      if (!n) return "";
      return n + (l.type === "SS" ? "SS" : "") + (l.lag ? (l.lag > 0 ? "+" : "") + l.lag : "");
    })
    .filter(Boolean)
    .join(", ");
}
function customCellHtml(t, f) {
  const v = t.custom[f.id];
  if (f.type === "checkbox") return v ? "☑" : "☐";
  if (v === undefined || v === null || v === "") return "";
  if (f.type === "currency") return money(+v);
  if (f.type === "percent") return v + "%";
  return escapeHtml(v);
}
function cellHtml(c, t, p) {
  const leaf = !t.summary;
  const ed = (field, html, title) =>
    `<div class="cell col-${c.key.replace(":", "-")} editable" style="width:${c.w}px" data-edit="${field}" data-id="${t.id}" title="${title || ""}">${html}</div>`;
  const ro = (html, cls = "") =>
    `<div class="cell col-${c.key.replace(":", "-")} ${cls}" style="width:${c.w}px">${html}</div>`;
  if (t.level === 0 && !["hours", "cost", "pct", "start", "end", "dur"].includes(c.key))
    return ro("");
  switch (c.key) {
    case "assignee": {
      if (!leaf) return ro("");
      const names = t.assignees.map(memberName);
      const chips = t.assignees
        .slice(0, 3)
        .map((m) => memberChip(m))
        .join("");
      const label =
        names.length === 1
          ? `<span class="aname">${escapeHtml(names[0])}</span>`
          : names.length > 3
            ? `<span class="aname">+${names.length - 3}</span>`
            : "";
      return ed(
        "assignee",
        `<span class="achips">${chips}${label}</span>`,
        names.join(", ") || "Click to assign",
      );
    }
    case "hours":
      return leaf ? ed("hours", fmtNum(t.hours)) : ro(fmtNum(t._hours) || "", "sum");
    case "cost":
      return ro(money(t._cost), leaf ? "" : "sum");
    case "start":
      return leaf
        ? ed("start", t.start ? fmtShort(parse(t.start)) : "—", "Click to change start")
        : ro(t.start ? fmtShort(parse(t.start)) : "—");
    case "dur": {
      const d = t.milestone ? "◆" : t.start ? durationOf(p, t) + "d" : "—";
      return leaf ? ed("dur", d, "Working days — click to change") : ro(d);
    }
    case "end":
      return leaf
        ? ed("end", t.end ? fmtShort(parse(t.end)) : "—", "Click to change due date")
        : ro(t.end ? fmtShort(parse(t.end)) : "—");
    case "pct":
      return leaf
        ? ed("pct", (t.progress || 0) + "%", "Click to change progress")
        : ro((t.progress || 0) + "%", isDone(t) ? "done" : "");
    case "pred":
      return leaf
        ? ed("pred", escapeHtml(predText(t, p)), "Row numbers this task waits for, e.g. 4, 7SS+2")
        : ro("");
    case "priority":
      return leaf
        ? ed("priority", t.priority ? `<span class="lvl pl${t.priority}">${t.priority}</span>` : "")
        : ro("");
    case "risk":
      return leaf
        ? ed("risk", t.risk ? `<span class="lvl pl${t.risk}">${t.risk}</span>` : "")
        : ro("");
    case "tags":
      return leaf
        ? ed("tags", t.tags.map((g) => `<span class="tag">${escapeHtml(g)}</span>`).join(""))
        : ro("");
    default:
      if (c.field) return leaf ? ed(c.key, customCellHtml(t, c.field)) : ro("");
  }
  return ro("");
}

/* ===================== RENDER ===================== */
function renderSheet() {
  const p = proj();
  autoSchedule(p);
  recompute(p);
  critSet = showCritical ? criticalTasks(p) : new Set();
  const rows = displayRows(p);
  const cols = visibleCols(p);
  const LW = leftWidth(p);
  left.style.width = LW + "px";
  left.style.setProperty("--name-w", nameW() + "px");

  const { s: start, e: end } = extentOf(
    p.tasks.filter((t) => !t.summary),
    false,
  );
  const total = days(start, end),
    W = total * dayWidth;
  const xOf = (t) => Math.round(((t - start) / DAY) * dayWidth);
  lastRange = { start, end, xOf };
  const rh = parseInt(cssVar("--row-h"));
  const rowPos = {};
  rows.forEach((r, k) => {
    if (r.kind === "task") rowPos[r.t.id] = k;
  });
  const base = p.activeBaseline ? p.baselines.find((b) => b.id === p.activeBaseline) : null;

  // ----- left: header + rows -----
  let lh = `<div class="col-head"><div class="c-num">#</div><div class="c-act" style="width:${nameW()}px">Activity</div>${cols
    .map(
      (c) =>
        `<div class="c-col col-${c.key.replace(":", "-")}" style="width:${c.w}px">${escapeHtml(c.label)}</div>`,
    )
    .join("")}</div>`;
  rows.forEach((r) => {
    if (r.kind === "add") {
      lh += `<div class="row addrow"><div class="c-num"></div><div class="r-add"><button data-addtask="${r.sec.id}">+ Add task</button><button data-addsec="${r.sec.id}">+ Add section</button></div></div>`;
      return;
    }
    const t = r.t;
    const leaf = !t.summary;
    const disc = t.summary
      ? `<span class="disc" data-disc="${t.id}">${t.collapsed ? "▸" : "▾"}</span>`
      : '<span class="disc empty"></span>';
    const tick = leaf
      ? `<span class="tick ${isDone(t) ? "on" : ""}" data-tick="${t.id}" role="checkbox" aria-checked="${isDone(t)}" title="Mark complete">${isDone(t) ? "✓" : ""}</span>`
      : "";
    const od = isOverdue(t) ? '<span class="odot" title="Overdue">●</span>' : "";
    const ms = t.milestone ? '<span class="msicon" title="Milestone">◆</span>' : "";
    const sw = t.color ? `<span class="tsw" style="background:${t.color}"></span>` : "";
    const addSub =
      t.level > 0 && t.level < MAX_LEVEL
        ? `<button class="addsub" data-addsub="${t.id}" title="Add subtask">+</button>`
        : "";
    const pad = 4 + Math.max(0, t.level - 1) * 16 + (t.level === 0 ? 0 : 6);
    lh += `<div class="row lvl${Math.min(t.level, 2)} ${t.level === 0 ? "section" : t.summary ? "parent" : ""} ${selected.has(t.id) ? "sel" : ""} ${isDone(t) && leaf ? "done" : ""} ${critSet.has(t.id) ? "critrow" : ""}" data-row="${t.id}">
      <div class="c-num">${r.i + 1}</div>
      <div class="r-act" style="width:${nameW()}px;padding-left:${pad}px"><span class="grip" data-grip="${t.id}" title="Drag to reorder">⠿</span>${disc}${tick}${od}${ms}${sw}<span class="name" data-name="${t.id}">${escapeHtml(t.name)}</span>${narrow() ? (leaf && t.assignees[0] ? memberChip(t.assignees[0]) : "") : addSub}</div>
      ${cols.map((c) => cellHtml(c, t, p)).join("")}</div>`;
  });

  // ----- right: bars -----
  let body = "";
  MM = { bars: [], rows: rows.length, width: W };
  rows.forEach((r, k) => {
    if (r.kind === "add") {
      body += '<div class="trow addtrow"></div>';
      return;
    }
    const t = r.t,
      i = r.i;
    const col = barColor(p, t, i);
    let inner = "";
    if (base && base.tasks[t.id] && !t.summary) {
      const [bs, be] = base.tasks[t.id];
      const bx = xOf(parse(bs)),
        bw = Math.max(dayWidth - 2, days(parse(bs), parse(be)) * dayWidth - 2);
      inner += `<div class="ghost" style="left:${bx}px;width:${bw}px" title="Baseline: ${fmtShort(parse(bs))} – ${fmtShort(parse(be))}"></div>`;
    }
    if (t.start) {
      const x = xOf(parse(t.start));
      const w = Math.max(dayWidth - 2, days(parse(t.start), parse(t.end)) * dayWidth - 2);
      MM.bars.push({ x, w, k, col: t.summary ? cssVar("--summary") : col });
      if (t.level === 0) {
        inner += `<div class="bracket" style="left:${x}px;width:${w}px"></div><div class="blabel" style="left:${x + w}px">${escapeHtml(t.name)}</div>`;
      } else if (t.summary) {
        inner += `<div class="bracket pb" style="left:${x}px;width:${w}px;background:${t.color || cssVar("--summary")}"></div><div class="blabel" style="left:${x + w}px">${escapeHtml(t.name)}</div>`;
      } else if (t.milestone) {
        inner += `<div class="mstone ${selected.has(t.id) ? "selbar" : ""} ${critSet.has(t.id) ? "crit" : ""}" data-bar="${t.id}" style="left:${x + dayWidth / 2 - 8}px;background:${col}" title="${escapeHtml(t.name)} · ${fmtShort(parse(t.start))}"></div><div class="blabel" style="left:${x + dayWidth / 2 + 6}px">${escapeHtml(t.name)}</div>`;
      } else {
        const fillW = Math.round((w * (t.progress || 0)) / 100);
        const faded = STATE.settings.colorMode !== "status" && !t.color && isOverdue(t);
        const who = t.assignees.length ? " · " + t.assignees.map(memberName).join(", ") : "";
        inner += `<div class="bar ${selected.has(t.id) ? "selbar" : ""} ${faded ? "overdue" : ""} ${critSet.has(t.id) ? "crit" : ""}" data-bar="${t.id}" style="left:${x}px;width:${w}px;background:${col}" title="${escapeHtml(t.name)} · ${fmtShort(parse(t.start))} – ${fmtShort(parse(t.end))}${escapeHtml(who)}">
          <div class="fill" style="width:${fillW}px;background:${shade(col, -45)}"></div><div class="handle"></div><div class="cdot" data-cdot="${t.id}" title="Drag to another bar to link"></div></div>
          <div class="blabel" style="left:${x + w}px">${escapeHtml(t.name)}</div>`;
      }
    }
    body += `<div class="trow" data-trow="${t.id}">${inner}</div>`;
  });

  // ----- dependency arrows -----
  const H = rows.length * rh;
  let paths = "";
  const ink = cssVar("--ink-soft");
  p.tasks.forEach((t) => {
    if (t.summary || !(t.id in rowPos) || !t.start) return;
    linksOf(t).forEach((l) => {
      const pr = taskById(l.pid, p);
      if (!pr || pr.summary || !(l.pid in rowPos) || !pr.start) return;
      const py = rowPos[l.pid] * rh + rh / 2;
      const sx = xOf(parse(t.start)) + (t.milestone ? dayWidth / 2 - 8 : 0),
        sy = rowPos[t.id] * rh + rh / 2;
      const r = 8;
      let d;
      const crit = critSet.has(t.id) && critSet.has(pr.id);
      if (l.type === "SS") {
        const px = xOf(parse(pr.start));
        const lx = Math.min(px, sx) - r;
        d = `M ${px} ${py} H ${lx} V ${sy} H ${sx}`;
      } else {
        const px = xOf(parse(pr.end)) + dayWidth;
        if (sx >= px + r * 2) d = `M ${px} ${py} H ${px + r} V ${sy} H ${sx}`;
        else {
          const my = sy > py ? sy - rh / 2 : sy + rh / 2;
          d = `M ${px} ${py} H ${px + r} V ${my} H ${sx - r} V ${sy} H ${sx}`;
        }
      }
      paths += `<path d="${d}" fill="none" stroke="${crit ? cssVar("--red") : ink}" stroke-width="${crit ? 1.5 : 1}" marker-end="url(#${crit ? "ahc" : "ah"})"/>`;
    });
  });
  const svg = `<svg class="arrows" width="${W}" height="${H}"><defs><marker id="ah" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="${ink}"/></marker><marker id="ahc" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="${cssVar("--red")}"/></marker></defs>${paths}</svg>`;

  // ----- workload panel -----
  let wlLeft = "",
    wlRight = "";
  if (showWorkload) [wlLeft, wlRight] = workloadPanel(p, start, end, xOf);

  left.innerHTML = lh + wlLeft;
  right.style.width = W + "px";
  right.innerHTML =
    buildHeader(start, end, xOf, p) +
    `<div class="canvas">${buildBg(start, end, xOf, p)}${todayLine(start, end, xOf)}${svg}${body}${wlRight}</div>`;
  lastRange.end = end;
  updateHint(p, end);
}

function updateHint(p, end) {
  const over = p.tasks.filter(isOverdue).length;
  let msg =
    "Tab / Shift+Tab indent · Enter new task · drag a bar to move, its end to resize, its dot to link · click a cell to edit · ⌘/Ctrl+K search";
  if (todayUTC > end) {
    const gap = Math.round((todayUTC - end) / DAY);
    msg = `Today is ${gap} day${gap === 1 ? "" : "s"} past this project's last date. ` + msg;
  }
  if (over) msg = `${over} task${over === 1 ? "" : "s"} overdue (red dot). ` + msg;
  if (filterActive()) msg = "Filter on — reorder by dragging is off. " + msg;
  document.getElementById("hint").textContent = msg;
}

/* ---------- workload panel under the chart ---------- */
function workloadPanel(p, start, end, xOf, projectsForLoad) {
  const ids = new Set();
  p.tasks.forEach((t) => !t.summary && t.assignees.forEach((m) => ids.add(m)));
  const members = STATE.members.filter((m) => ids.has(m.id));
  const load = workload(projectsForLoad || Object.values(STATE.projects));
  let L = `<div class="wl-head">Workload availability · hours per day, all projects</div>`;
  let R = `<div class="wl-headr"></div>`;
  if (!members.length) {
    L += `<div class="wl-row"><span class="empty-note">Assign people and add Hours to see workload.</span></div>`;
    R += `<div class="wl-lane"></div>`;
  }
  members.forEach((m) => {
    L += `<div class="wl-row">${memberChip(m.id)}<span class="wl-name">${escapeHtml(m.name)}</span><span class="wl-cap">${m.capacity || 8}h/day</span></div>`;
    R += `<div class="wl-lane">${workloadCells(m, load.get(m.id), start, end, xOf, p)}</div>`;
  });
  return [L, R];
}
function workloadCells(m, mm, start, end, xOf, p) {
  let h = "";
  const cap = m.capacity || 8;
  // Whole hours fit a narrow day; one decimal needs a wider one.
  const label = (v) => (dayWidth >= 26 ? fmtNum(v) : dayWidth >= 15 ? String(Math.round(v)) : "");
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const x = xOf(d);
    if (inTimeOff(m, d)) {
      h += `<div class="wl-off" style="left:${x}px;width:${dayWidth}px" title="Time off"></div>`;
      continue;
    }
    const v = mm ? mm.get(d) || 0 : 0;
    if (!v) continue;
    const over = v > cap + 1e-6;
    const ratio = Math.min(1, v / cap);
    h += `<div class="wl-cell ${over ? "over" : ""}" style="left:${x}px;width:${dayWidth}px;--r:${ratio}" title="${fmtLong(d)}: ${fmtNum(v)}h of ${cap}h">${label(v)}</div>`;
  }
  return h;
}

/* ===================== EDITING ===================== */
/** Click-to-edit for table cells. */
function openCellEditor(id, field) {
  clearTimeout(selectTimer);
  if (!selected.has(id) || selected.size > 1) {
    selectOnly(id);
    render();
  }
  const t = taskById(id);
  if (!t) return;
  if (field === "assignee") {
    renderDetails(true);
    const a = document.getElementById("dAsgAdd");
    if (a) a.focus();
    return;
  }
  const cell = left.querySelector(`[data-edit="${field}"][data-id="${id}"]`);
  if (!cell) return;
  const f = field.startsWith("f:") ? STATE.fields.find((x) => "f:" + x.id === field) : null;
  if (f && f.type === "checkbox") {
    t.custom[f.id] = !t.custom[f.id];
    render();
    return;
  }
  let inp;
  if (f && f.type === "dropdown") {
    inp = document.createElement("select");
    inp.innerHTML =
      `<option value=""></option>` +
      (f.options || [])
        .map((o) => `<option ${t.custom[f.id] === o ? "selected" : ""}>${escapeHtml(o)}</option>`)
        .join("");
  } else {
    inp = document.createElement("input");
    if (field === "start" || field === "end") {
      inp.type = "date";
      inp.value = (field === "start" ? t.start : t.end) || "";
    } else if (
      ["dur", "pct", "hours", "priority", "risk"].includes(field) ||
      (f && f.type !== "text")
    ) {
      inp.type = "number";
      if (field === "dur") {
        inp.min = 1;
        inp.value = t.start ? durationOf(proj(), t) || 1 : 1;
      } else if (field === "pct") {
        inp.min = 0;
        inp.max = 100;
        inp.step = 5;
        inp.value = t.progress || 0;
      } else if (field === "hours") {
        inp.min = 0;
        inp.step = 0.5;
        inp.value = t.hours ?? "";
      } else if (field === "priority" || field === "risk") {
        inp.min = 1;
        inp.max = 5;
        inp.value = t[field] ?? "";
      } else {
        inp.step = f.type === "integer" ? 1 : "any";
        inp.value = t.custom[f.id] ?? "";
      }
    } else {
      inp.type = "text";
      if (field === "pred") inp.value = predText(t);
      else if (field === "tags") {
        inp.value = t.tags.join(", ");
        inp.setAttribute("list", "tagList");
      } else inp.value = t.custom[f.id] ?? "";
    }
  }
  inp.className = "cell-in" + (inp.type === "date" ? " date" : "");
  cell.textContent = "";
  cell.appendChild(inp);
  if (field === "tags")
    cell.insertAdjacentHTML(
      "beforeend",
      `<datalist id="tagList">${allTags()
        .map((g) => `<option value="${escapeHtml(g)}">`)
        .join("")}</datalist>`,
    );
  inp.focus();
  if (inp.select && inp.type !== "date") inp.select();
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit) commitCell(t, field, inp.value, f);
    render();
  };
  inp.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Enter") {
      ev.preventDefault();
      finish(true);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      finish(false);
    }
  });
  inp.addEventListener("blur", () => finish(true));
  inp.addEventListener("click", (ev) => ev.stopPropagation());
  if (inp.tagName === "SELECT") inp.addEventListener("change", () => finish(true));
}
function commitCell(t, field, v, f) {
  const p = proj();
  if (field === "start") setStart(t, v, p);
  else if (field === "end") setEnd(t, v);
  else if (field === "dur") v !== "" && setDuration(t, v, p);
  else if (field === "pct") v !== "" && setProgress(t, v);
  else if (field === "hours") t.hours = v === "" ? null : Math.max(0, +v);
  else if (field === "priority" || field === "risk")
    t[field] = v === "" ? null : clamp(Math.round(+v), 1, 5);
  else if (field === "pred") setPredText(t, v);
  else if (field === "tags")
    t.tags = [
      ...new Set(
        v
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
  else if (f) {
    if (v === "") delete t.custom[f.id];
    else if (["number", "currency", "percent", "integer"].includes(f.type))
      t.custom[f.id] = f.type === "integer" ? Math.round(+v) : +v;
    else t.custom[f.id] = v;
  }
}
/** "4, 7SS+2" → links to rows 4 (finish→start) and 7 (start→start, 2 days lag). */
function setPredText(t, text) {
  const p = proj();
  const want = [];
  const bad = [];
  text
    .split(/[,;\s]+/)
    .filter(Boolean)
    .forEach((tok) => {
      const m = tok.match(/^(\d+)(FS|SS)?([+-]\d+)?d?$/i);
      const pr = m && p.tasks[+m[1] - 1];
      if (!pr || pr.summary || pr.id === t.id) return bad.push(tok);
      want.push({ pid: pr.id, type: (m[2] || "FS").toUpperCase(), lag: m[3] ? +m[3] : 0 });
    });
  t.deps.slice().forEach((d) => removeLink(t, d));
  want.forEach((w) => {
    if (!addLink(t, w.pid, w.type, w.lag)) bad.push(String(p.tasks.indexOf(taskById(w.pid)) + 1));
  });
  if (bad.length) toast("Skipped: " + bad.join(", ") + " (not a task row, or would make a loop)");
}

function toggleDone(t) {
  t.progress = isDone(t) ? 0 : 100;
}

/** Inline rename. With chain=true, Enter adds the next task below and renames it. */
/** Rename in place. chain: Enter makes the next row. fresh: this row was just made by Enter, so Esc removes it. */
function startRename(id, chain = false, fresh = false) {
  const nm = left.querySelector(`[data-name="${id}"]`);
  if (!nm) return;
  clearTimeout(selectTimer);
  nm.contentEditable = "true";
  nm.focus();
  const range = document.createRange();
  range.selectNodeContents(nm);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  let next = false,
    drop = false;
  const finish = () => {
    nm.contentEditable = "false";
    const t = taskById(id);
    if (drop && t) {
      const p = proj();
      p.tasks.splice(p.tasks.indexOf(t), 1);
      refreshStructure(p);
      clearSelection();
      return render();
    }
    if (t) t.name = nm.textContent.trim() || t.name;
    selectOnly(id);
    if (next && t) {
      const nt = insertTaskAfter(t);
      render();
      startRename(nt.id, true, true);
    } else render();
  };
  nm.addEventListener("blur", finish, { once: true });
  nm.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Enter") {
      ev.preventDefault();
      next = chain;
      nm.blur();
    }
    if (ev.key === "Escape") {
      nm.textContent = taskById(id).name;
      drop = fresh;
      nm.blur();
    }
    if (ev.key === "Tab") {
      ev.preventDefault();
      nm.blur();
      selectOnly(id);
      indentSelected(ev.shiftKey ? -1 : 1);
    }
  });
}

/* ---------- adding rows ---------- */
function newTaskDates(after) {
  let start = todayUTC;
  if (after && !after.summary && after.end) start = nextWork(proj(), addDays(parse(after.end), 1));
  else start = nextWork(proj(), start);
  return { start: fmtISO(start), end: fmtISO(addWork(proj(), start, 2)) };
}
/** New task right below t (after t's subtasks), at t's level. */
function insertTaskAfter(t) {
  const arr = tasks();
  const i = indexOf(t.id);
  const nt = T("New task", Math.max(1, t.level), newTaskDates(t));
  arr.splice(i + 1 + descendants(i).length, 0, nt);
  selectOnly(nt.id);
  return nt;
}
function addTask() {
  const arr = tasks();
  const sel = selectedId ? taskById(selectedId) : null;
  let nt;
  if (sel && sel.level > 0) nt = insertTaskAfter(sel);
  else {
    const si = sel && sel.level === 0 ? indexOf(sel.id) : currentSectionIndex();
    nt = T("New task", 1, newTaskDates(null));
    if (si < 0) arr.push(nt);
    else arr.splice(si + 1 + descendants(si).length, 0, nt);
    selectOnly(nt.id);
  }
  if (filterActive()) filter = emptyFilter();
  setView("sheet");
  startRename(nt.id, true);
}
function addTaskInSection(secId) {
  const arr = tasks();
  const si = indexOf(secId);
  const ds = descendants(si);
  const lastLeaf = ds
    .map((j) => arr[j])
    .filter((t) => !t.summary && t.end)
    .pop();
  const nt = T("New task", 1, newTaskDates(lastLeaf));
  arr.splice(si + 1 + ds.length, 0, nt);
  selectOnly(nt.id);
  render();
  startRename(nt.id, true);
}
function addSection(afterSecId) {
  const arr = tasks();
  const nt = T("New section", 0, { summary: true });
  const child = T("New task", 1, newTaskDates(null));
  if (afterSecId) {
    const si = indexOf(afterSecId);
    arr.splice(si + 1 + descendants(si).length, 0, nt, child);
  } else arr.push(nt, child);
  selectOnly(nt.id);
  if (filterActive()) filter = emptyFilter();
  setView("sheet");
  startRename(nt.id);
}
function addSubtask(id) {
  const arr = tasks();
  const i = indexOf(id);
  const t = arr[i];
  if (t.level >= MAX_LEVEL) return toast("Subtasks go up to " + MAX_LEVEL + " levels deep.");
  const nt = T(
    "New subtask",
    t.level + 1,
    t.start && !t.summary ? { start: t.start, end: t.end } : newTaskDates(null),
  );
  if (!t.summary) {
    // a task with links becomes a parent: its links move to the new subtask
    nt.deps = t.deps;
    nt.depInfo = t.depInfo;
    t.deps = [];
    t.depInfo = {};
    arr.forEach((x) => {
      if (x.deps.includes(t.id)) {
        x.deps = x.deps.map((d) => (d === t.id ? nt.id : d));
        if (x.depInfo[t.id]) {
          x.depInfo[nt.id] = x.depInfo[t.id];
          delete x.depInfo[t.id];
        }
      }
    });
  }
  t.collapsed = false;
  arr.splice(i + 1 + descendants(i).length, 0, nt);
  selectOnly(nt.id);
  render();
  startRename(nt.id, true);
}
function currentSectionIndex() {
  const arr = tasks();
  if (selectedId) {
    const i = indexOf(selectedId);
    for (let j = i; j >= 0; j--) if (arr[j].level === 0) return j;
  }
  for (let j = arr.length - 1; j >= 0; j--) if (arr[j].level === 0) return j;
  return -1;
}

/* ---------- indent / outdent ---------- */
/** Top-most selected rows (a selected row inside another selected row is skipped). */
function selectedRoots() {
  const arr = tasks();
  const out = [];
  let skipUntil = -1,
    skipLevel = 0;
  arr.forEach((t, i) => {
    if (i <= skipUntil && t.level > skipLevel) return;
    if (selected.has(t.id)) {
      out.push(i);
      skipUntil = i + descendants(i).length;
      skipLevel = t.level;
    }
  });
  return out;
}
function indentSelected(dir) {
  const arr = tasks();
  let changed = false;
  const roots = selectedRoots();
  (dir > 0 ? roots : roots.slice().reverse()).forEach((i) => {
    const t = arr[i];
    if (t.level === 0) return;
    const block = [i, ...descendantsIn(arr, i)];
    if (dir > 0) {
      const prev = arr[i - 1];
      if (!prev || prev.level < t.level || prev.level === 0) return;
      if (block.some((j) => arr[j].level + 1 > MAX_LEVEL))
        return toast("Subtasks go up to " + MAX_LEVEL + " levels deep.");
      const parent = (() => {
        for (let j = i - 1; j >= 0; j--) if (arr[j].level === t.level) return arr[j];
        return null;
      })();
      block.forEach((j) => arr[j].level++);
      if (parent) {
        parent.collapsed = false;
        dropLinksOnParent(parent);
      }
      changed = true;
    } else {
      if (t.level <= 1) return;
      block.forEach((j) => arr[j].level--);
      changed = true;
    }
  });
  if (changed) render();
}
/** Parents get their dates from subtasks, so links on a new parent move to its first subtask. */
function dropLinksOnParent(parent) {
  const arr = tasks();
  if (!parent.deps.length && !arr.some((x) => x.deps.includes(parent.id))) return;
  const i = indexOf(parent.id);
  const child = arr[i + 1];
  if (!child) return;
  parent.deps.forEach((d) =>
    addLink(child, d, (parent.depInfo[d] || {}).type, (parent.depInfo[d] || {}).lag),
  );
  parent.deps = [];
  parent.depInfo = {};
  arr.forEach((x) => {
    if (x.deps.includes(parent.id)) {
      const info = x.depInfo[parent.id] || {};
      removeLink(x, parent.id);
      if (x.id !== child.id) addLink(x, child.id, info.type, info.lag);
    }
  });
}

/* ---------- delete / duplicate / copy / paste ---------- */
function deleteTasks(ids) {
  const arr = tasks();
  const rm = new Set();
  ids.forEach((id) => {
    const i = indexOf(id);
    if (i < 0) return;
    rm.add(i);
    descendants(i).forEach((j) => rm.add(j));
  });
  if (!rm.size) return;
  const secs = [...rm].map((j) => arr[j]).filter((t) => t.level === 0);
  if (secs.length || rm.size > 1) {
    const n = rm.size;
    const what =
      secs.length === 1 && ids.length === 1
        ? `section "${secs[0].name}" and its ${n - 1} task${n - 1 === 1 ? "" : "s"}`
        : `${n} row${n === 1 ? "" : "s"}`;
    if (!confirm(`Delete ${what}? (You can undo this.)`)) return;
  }
  const gone = new Set([...rm].map((j) => arr[j].id));
  [...rm].sort((a, b) => b - a).forEach((j) => arr.splice(j, 1));
  arr.forEach((x) => [...x.deps].forEach((d) => gone.has(d) && removeLink(x, d)));
  clearSelection();
  render();
}
function copySelected() {
  const arr = tasks();
  const idx = new Set();
  selectedRoots().forEach((i) => {
    idx.add(i);
    descendants(i).forEach((j) => idx.add(j));
  });
  if (!idx.size) return;
  clipboard = [...idx]
    .sort((a, b) => a - b)
    .map((j) => JSON.parse(JSON.stringify(arr[j], (k, v) => (k[0] === "_" ? undefined : v))));
  toast(`Copied ${clipboard.length} row${clipboard.length === 1 ? "" : "s"}`);
}
function pasteClipboard() {
  if (!clipboard || !clipboard.length) return;
  const arr = tasks();
  const copy = cloneTasks(clipboard);
  const minLvl = Math.min(...copy.map((t) => t.level));
  const sel = selectedId ? taskById(selectedId) : null;
  let at = arr.length,
    baseLevel = minLvl;
  if (sel) {
    const i = indexOf(sel.id);
    at = i + 1 + descendants(i).length;
    baseLevel = minLvl === 0 ? 0 : Math.max(1, sel.level);
  } else if (minLvl > 0 && !arr.length) {
    copy.unshift(T("Pasted", 0, { summary: true }));
  }
  const delta = baseLevel - minLvl;
  copy.forEach((t) => (t.level = clamp(t.level + delta, 0, MAX_LEVEL)));
  arr.splice(at, 0, ...copy);
  selected = new Set(copy.map((t) => t.id));
  selectedId = copy[0].id;
  render();
}
function duplicateSelected() {
  copySelected();
  pasteClipboard();
}
/** Link the selected tasks one after another, top to bottom. */
function chainSelected() {
  const list = tasks().filter((t) => selected.has(t.id) && !t.summary);
  let n = 0;
  for (let k = 1; k < list.length; k++) if (addLink(list[k], list[k - 1].id)) n++;
  toast(n ? `Linked ${n} task${n === 1 ? "" : "s"} in a chain` : "Nothing to link");
  render();
}

/* ===================== POINTER INTERACTION (Sheet) ===================== */
left.addEventListener("click", (e) => {
  if (viewMode !== "sheet") return;
  if (e.target.closest(".cell-in")) return;
  const at = e.target.closest("[data-addtask]");
  if (at) return addTaskInSection(at.dataset.addtask);
  const as = e.target.closest("[data-addsec]");
  if (as) return addSection(as.dataset.addsec);
  const tk = e.target.closest("[data-tick]");
  if (tk) {
    toggleDone(taskById(tk.dataset.tick));
    return render();
  }
  const sub = e.target.closest("[data-addsub]");
  if (sub) return addSubtask(sub.dataset.addsub);
  const ed = e.target.closest("[data-edit]");
  if (ed && !e.shiftKey && !e.metaKey && !e.ctrlKey)
    return openCellEditor(ed.dataset.id, ed.dataset.edit);
  const disc = e.target.closest("[data-disc]");
  if (disc) {
    const t = taskById(disc.dataset.disc);
    t.collapsed = !t.collapsed;
    return render();
  }
  const row = e.target.closest("[data-row]");
  if (row) clickSelect(row.dataset.row, e);
});
function clickSelect(id, e) {
  clearTimeout(selectTimer);
  if (e.shiftKey && anchorId) {
    const ids = displayRows()
      .filter((r) => r.kind === "task")
      .map((r) => r.t.id);
    const a = ids.indexOf(anchorId),
      b = ids.indexOf(id);
    if (a >= 0 && b >= 0) {
      selected = new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
      selectedId = id;
      return render();
    }
  }
  if (e.metaKey || e.ctrlKey) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    selectedId = selected.has(id) ? id : [...selected].pop() || null;
    anchorId = id;
    return render();
  }
  // small delay so a double-click can rename instead
  selectTimer = setTimeout(() => {
    selectOnly(id);
    render();
  }, 170);
}
left.addEventListener("dblclick", (e) => {
  if (viewMode !== "sheet") return;
  const nm = e.target.closest("[data-name]");
  if (nm) startRename(nm.dataset.name);
});

// ----- drag a row (and its subtasks) up or down -----
function moveBlock(srcStart, blockLen, dest) {
  const arr = tasks();
  if (dest >= srcStart && dest < srcStart + blockLen) return false;
  const block = arr.splice(srcStart, blockLen);
  if (dest > srcStart) dest -= blockLen;
  dest = clamp(dest, 0, arr.length);
  // keep nesting valid where the block lands
  if (block[0].level > 0) {
    const prev = arr[dest - 1];
    const maxL = prev ? prev.level + 1 : 1;
    const nl = clamp(block[0].level, 1, Math.min(maxL, MAX_LEVEL));
    const dl = nl - block[0].level;
    block.forEach((t) => (t.level = clamp(t.level + dl, 1, MAX_LEVEL)));
  }
  arr.splice(dest, 0, ...block);
  return true;
}
left.addEventListener("pointerdown", (e) => {
  if (viewMode !== "sheet") return;
  const grip = e.target.closest("[data-grip]");
  if (!grip) return;
  e.preventDefault();
  clearTimeout(selectTimer);
  if (filterActive() || proj().sort === "date") {
    toast(
      filterActive()
        ? "Clear the filter to reorder rows."
        : "Switch Sort to Manual to reorder rows.",
    );
    return;
  }
  const id = grip.dataset.grip,
    srcStart = indexOf(id);
  if (srcStart < 0) return;
  const blockLen = 1 + descendants(srcStart).length;
  const blockIds = new Set(
    tasks()
      .slice(srcStart, srcStart + blockLen)
      .map((t) => t.id),
  );
  const rowEls = () => Array.from(left.querySelectorAll(".row[data-row]"));
  rowEls().forEach((el) => blockIds.has(el.dataset.row) && el.classList.add("dragging"));
  document.body.style.userSelect = "none";
  let drop = null;
  const clearMarks = () => rowEls().forEach((r) => r.classList.remove("dropabove", "dropbelow"));
  function move(ev) {
    ev.preventDefault();
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const row = under && under.closest(".row[data-row]");
    clearMarks();
    drop = null;
    if (!row || !left.contains(row)) return;
    const hid = row.dataset.row;
    if (blockIds.has(hid)) return;
    const rect = row.getBoundingClientRect();
    const after = ev.clientY > rect.top + rect.height / 2;
    row.classList.add(after ? "dropbelow" : "dropabove");
    drop = { hid, after };
  }
  function up() {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    clearMarks();
    rowEls().forEach((r) => r.classList.remove("dragging"));
    document.body.style.userSelect = "";
    if (drop) {
      const hi = indexOf(drop.hid);
      const h = tasks()[hi];
      // below a collapsed parent or a section drops past its whole block
      const dest = drop.after
        ? h.summary && (h.collapsed || h.level === 0)
          ? hi + 1 + descendants(hi).length
          : hi + 1
        : hi;
      if (moveBlock(srcStart, blockLen, dest)) {
        selectOnly(id);
        render();
      }
    }
  }
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
});

// ----- drag bars: move, resize, or link -----
right.addEventListener("pointerdown", (e) => {
  if (viewMode !== "sheet") return;
  const cdot = e.target.closest("[data-cdot]");
  if (cdot) return startLinkDrag(e, cdot.dataset.cdot);
  const bar = e.target.closest("[data-bar]");
  if (!bar) return;
  const id = bar.dataset.bar;
  const p = proj();
  const t = taskById(id);
  if (!selected.has(id)) selectOnly(id);
  selectedId = id;
  const rect = bar.getBoundingClientRect();
  const resizing =
    !t.milestone &&
    (e.target.classList.contains("handle") ||
      (e.pointerType !== "mouse" && e.clientX > rect.right - 22));
  const movers = resizing
    ? [id]
    : [...selected].filter((x) => {
        const k = taskById(x);
        return k && !k.summary && k.start;
      });
  const followers = STATE.settings.keepLag ? successorsOf(movers, p) : [];
  const orig = {};
  [...movers, ...followers].forEach((x) => {
    const k = taskById(x);
    if (k && k.start) orig[x] = [parse(k.start), parse(k.end)];
  });
  const startX = e.clientX;
  e.preventDefault();
  holdHistory();
  let moved = false;
  function move(ev) {
    ev.preventDefault();
    const dd = Math.round((ev.clientX - startX) / dayWidth);
    if (!moved && dd === 0) return;
    moved = true;
    if (resizing) {
      const [os, oe] = orig[id];
      t.end = fmtISO(Math.max(os, addDays(oe, dd)));
      followers.forEach((x) => {
        const k = taskById(x);
        const [fs, fe] = orig[x];
        const shift = Math.round((parse(t.end) - oe) / DAY);
        k.start = fmtISO(addDays(fs, shift));
        k.end = fmtISO(addDays(fe, shift));
      });
    } else
      Object.entries(orig).forEach(([x, [os, oe]]) => {
        const k = taskById(x);
        k.start = fmtISO(addDays(os, dd));
        k.end = fmtISO(addDays(oe, dd));
      });
    render();
  }
  function up() {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    releaseHistory();
    if (!moved) render();
  }
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
});
function startLinkDrag(e, fromId) {
  e.preventDefault();
  e.stopPropagation();
  const canvas = right.querySelector(".canvas");
  const cr = canvas.getBoundingClientRect();
  const dot = e.target.getBoundingClientRect();
  const x0 = dot.left + dot.width / 2 - cr.left,
    y0 = dot.top + dot.height / 2 - cr.top;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "linkdrag");
  svg.setAttribute("width", canvas.offsetWidth);
  svg.setAttribute("height", canvas.offsetHeight);
  svg.innerHTML = `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0}" />`;
  canvas.appendChild(svg);
  const line = svg.querySelector("line");
  let target = null;
  function move(ev) {
    ev.preventDefault();
    line.setAttribute("x2", ev.clientX - cr.left);
    line.setAttribute("y2", ev.clientY - cr.top);
    right.querySelectorAll(".linktarget").forEach((b) => b.classList.remove("linktarget"));
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const b = under && (under.closest("[data-bar]") || under.closest("[data-trow]"));
    target = null;
    if (b) {
      const tid = b.dataset.bar || b.dataset.trow;
      const tt = taskById(tid);
      if (tt && !tt.summary && tid !== fromId) {
        target = tid;
        const bb = right.querySelector(`[data-bar="${tid}"]`);
        if (bb) bb.classList.add("linktarget");
      }
    }
  }
  function up() {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    svg.remove();
    if (target) {
      if (addLink(taskById(target), fromId))
        toast("Linked: " + taskById(target).name + " now waits for " + taskById(fromId).name);
      else toast("Can't link these (already linked, or it would make a loop).");
    }
    render();
  }
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
}
right.addEventListener("click", (e) => {
  if (viewMode !== "sheet") return;
  const tr = e.target.closest("[data-trow]");
  if (tr && !e.target.closest("[data-bar]")) clickSelect(tr.dataset.trow, e);
});

// ----- right-click (or long-press) a day in the header: holiday / highlight -----
function dayFromEvent(e) {
  const el = e.target.closest("[data-day]");
  if (el) return +el.dataset.day;
  if (!e.target.closest(".time-head")) return null;
  const rr = right.getBoundingClientRect();
  return lastRange.start + Math.floor((e.clientX - rr.left) / dayWidth) * DAY;
}
function dayMenu(day, point) {
  const p = proj();
  const h = cal(p).hi.get(day);
  const iso = fmtISO(day);
  const items = [{ heading: fmtLong(day) }];
  if (h) {
    items.push({
      label: h.kind === "holiday" ? "Remove holiday" : "Remove highlight",
      danger: true,
      action: () => {
        p.holidays = p.holidays.filter((x) => x !== h);
        render();
      },
    });
    items.push({ label: "Edit dates…", action: () => openWorkdaysDialog() });
  } else {
    items.push({
      label: "Mark as holiday (non-working)",
      action: () => {
        p.holidays.push({ id: genId("h"), start: iso, end: iso, kind: "holiday", name: "Holiday" });
        render();
      },
    });
    items.push({
      label: "Highlight day",
      action: () => {
        p.holidays.push({
          id: genId("h"),
          start: iso,
          end: iso,
          kind: "highlight",
          name: "",
          color: "#F2D57E",
        });
        render();
      },
    });
  }
  items.push({ sep: true }, { label: "Working days & holidays…", action: openWorkdaysDialog });
  openMenu(null, items, { point });
}
right.addEventListener("contextmenu", (e) => {
  if (viewMode !== "sheet") return;
  const day = dayFromEvent(e);
  if (day === null) return;
  e.preventDefault();
  dayMenu(day, { x: e.clientX, y: e.clientY });
});
let pressTimer = null;
right.addEventListener("pointerdown", (e) => {
  if (viewMode !== "sheet" || e.pointerType === "mouse") return;
  if (!e.target.closest(".time-head")) return;
  const day = dayFromEvent(e);
  if (day === null) return;
  const pt = { x: e.clientX, y: e.clientY };
  pressTimer = setTimeout(() => dayMenu(day, pt), 550);
  const cancel = () => clearTimeout(pressTimer);
  document.addEventListener("pointerup", cancel, { once: true });
  document.addEventListener("pointermove", cancel, { once: true });
});
