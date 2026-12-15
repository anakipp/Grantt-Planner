/* =====================================================================
   overview.js — "All projects": every project on one timeline, with
   progress, status, folders, drag to reorder, and a color per project.
   ===================================================================== */

function projSpan(p) {
  let s = null,
    e = null;
  leafTasks(p).forEach((t) => {
    if (!t.start) return;
    const ss = parse(t.start),
      ee = parse(t.end);
    if (s === null || ss < s) s = ss;
    if (e === null || ee > e) e = ee;
  });
  return { s, e };
}
function overviewProjects() {
  const all = Object.values(STATE.projects);
  if (!folderView) return all;
  const f = STATE.folders.find((x) => x.id === folderView);
  if (!f) {
    folderView = null;
    return all;
  }
  return all.filter((p) => f.projectIds.includes(p.id));
}
/** Lock in default colors before reordering, so moving one doesn't recolor the others. */
function reorderProjects(ids) {
  const old = STATE.projects;
  Object.values(old).forEach((p, pi) => {
    if (!p.color) p.color = PROJ_COLORS[pi % PROJ_COLORS.length];
  });
  const next = {};
  ids.forEach((id) => (next[id] = old[id]));
  Object.keys(old).forEach((id) => !next[id] && (next[id] = old[id]));
  STATE.projects = next;
}

function renderOverview() {
  const list = overviewProjects();
  list.forEach((p) => recompute(p));
  const allLeaves = [];
  list.forEach((p) => leafTasks(p).forEach((t) => t.start && allLeaves.push(t)));
  left.style.width = "";
  const { s: start, e: end } = extentOf(allLeaves, true);
  const total = days(start, end),
    W = total * dayWidth;
  const xOf = (t) => Math.round(((t - start) / DAY) * dayWidth);
  lastRange = { start, end, xOf };
  MM = { bars: [], rows: 0, width: W };

  const weeks = [];
  for (let t = start; t <= end; t = addDays(t, 7)) weeks.push(t);
  const spans = list.map(projSpan);
  const loads = weeks.map((wk) => {
    const we = addDays(wk, 6);
    return spans.filter((sp) => sp.s !== null && sp.s <= we && sp.e >= wk).length;
  });
  const maxLoad = Math.max(1, ...loads);
  let load = '<div class="loadrow">';
  weeks.forEach((wk, k) => {
    const h = Math.round((loads[k] / maxLoad) * 38);
    const x = xOf(wk);
    const w = 7 * dayWidth - 1;
    const tone =
      loads[k] >= 3 ? cssVar("--red") : loads[k] === 2 ? cssVar("--c1") : cssVar("--summary");
    if (loads[k] > 0)
      load += `<div class="loadbar" style="left:${x}px;width:${w}px;height:${h}px;background:${tone};opacity:${loads[k] >= 3 ? 0.85 : 0.5}"></div>`;
    load += `<div class="loadnum" style="left:${x}px;width:${w}px">${loads[k] || ""}</div>`;
  });
  load += "</div>";

  const folderSel = `<select id="ovFolder" class="ov-folder" title="Show a folder of projects"><option value="">All projects (${Object.keys(STATE.projects).length})</option>${STATE.folders
    .map(
      (f) =>
        `<option value="${f.id}" ${folderView === f.id ? "selected" : ""}>${escapeHtml(f.name)} (${f.projectIds.length})</option>`,
    )
    .join("")}<option value="__manage">Manage folders…</option></select>`;
  let lh = `<div class="loadhead">${folderSel}</div><div class="loadlabel">Concurrent load →</div>`;
  let lanes = "";
  let row = 0;
  list.forEach((p) => {
    const pi = Object.keys(STATE.projects).indexOf(p.id);
    const sp = projSpan(p);
    const col = projColor(p, pi);
    const over = p.tasks.filter(isOverdue).length;
    const range = sp.s !== null ? `${fmtShort(sp.s)} – ${fmtShort(sp.e)}` : "no dates";
    const st = projectStatus(p);
    const pct = Math.round(projectProgress(p));
    const expanded = ovExpanded.has(p.id);
    const caret = `<span class="disc" data-ovtoggle="${p.id}">${expanded ? "▾" : "▸"}</span>`;
    const grip = `<span class="grip" data-projgrip="${p.id}" title="Drag to reorder">⠿</span>`;
    const swatch = `<label class="swatch" title="Change project color" style="background:${col}"><input type="color" data-projcolor="${p.id}" value="${col}" aria-label="Project color"></label>`;
    lh += `<div class="ov-row" data-ovrow="${p.id}"><div class="ov-rowin">${grip}${caret}${swatch}<div class="ov-txt" data-open="${p.id}">
        <div class="ov-name">${escapeHtml(p.name)}</div>
        <div class="ov-meta">${range} · ${pct}%${st.cls ? ` · <span class="stat ${st.cls}">${st.label}</span>` : ""}${over ? ` · <span class="over">${over} overdue</span>` : ""}</div></div>
        <button class="iconbtn info" data-projinfo="${p.id}" title="Project progress and totals">ⓘ</button></div></div>`;
    let segs = "";
    if (sp.s !== null) {
      const ex = xOf(sp.s);
      const ew = days(sp.s, sp.e) * dayWidth;
      segs += `<div class="ovenv" style="left:${ex}px;width:${ew}px;background:${col}"></div>`;
      segs += `<div class="ovprog" style="left:${ex}px;width:${Math.round((ew * pct) / 100)}px;background:${col}" title="${pct}% complete"></div>`;
    }
    leafTasks(p).forEach((t) => {
      if (!t.start) return;
      const x = xOf(parse(t.start));
      const w = Math.max(dayWidth - 1, days(parse(t.start), parse(t.end)) * dayWidth - 1);
      MM.bars.push({ x, w, k: row, col });
      if (t.milestone)
        segs += `<div class="ovms" style="left:${x + dayWidth / 2 - 5}px;background:${col}"></div>`;
      else
        segs += `<div class="ovseg" style="left:${x}px;width:${w}px;background:${col};opacity:${isOverdue(t) ? 0.45 : 1}"></div>`;
    });
    lanes += `<div class="ovlane" data-open="${p.id}">${segs}</div>`;
    row++;
    if (expanded) {
      p.tasks.forEach((t, i) => {
        lh += `<div class="ov-sub lvl${Math.min(t.level, 3)}" data-opentask="${p.id}:${t.id}"><span class="nm">${escapeHtml(t.name)}</span></div>`;
        let bar = "";
        if (t.start) {
          const x = xOf(parse(t.start)),
            w = Math.max(dayWidth - 2, days(parse(t.start), parse(t.end)) * dayWidth - 2);
          if (t.summary)
            bar = `<div class="dbracket" style="left:${x}px;width:${w}px"></div><div class="dlabel" style="left:${x + w}px">${escapeHtml(t.name)}</div>`;
          else if (t.milestone)
            bar = `<div class="ovms d" style="left:${x + dayWidth / 2 - 6}px;background:${col}"></div><div class="dlabel" style="left:${x + dayWidth}px">${escapeHtml(t.name)}</div>`;
          else {
            const c2 = t.color || (STATE.settings.colorMode === "status" ? barColor(p, t, i) : col);
            const fillW = Math.round((w * (t.progress || 0)) / 100);
            bar = `<div class="dbar" style="left:${x}px;width:${w}px;background:${c2};opacity:${isOverdue(t) ? 0.55 : 1}"><div class="dfill" style="width:${fillW}px;background:${shade(c2, -45)}"></div></div><div class="dlabel" style="left:${x + w}px">${escapeHtml(t.name)}</div>`;
          }
        }
        lanes += `<div class="dtrow" data-opentask="${p.id}:${t.id}">${bar}</div>`;
        row++;
      });
    }
  });
  if (!list.length) {
    lh += `<div class="ov-row"><span class="empty-note">No projects in this folder.</span></div>`;
    lanes += `<div class="ovlane"></div>`;
  }
  MM.rows = row;
  left.innerHTML = lh;
  right.style.width = W + "px";
  right.innerHTML =
    buildHeader(start, end, xOf, null) +
    `<div class="canvas">${buildBg(start, end, xOf, null)}${todayLine(start, end, xOf)}${load}${lanes}</div>`;
  document.getElementById("ovFolder").onchange = (e) => {
    if (e.target.value === "__manage") {
      e.target.value = folderView || "";
      return openFoldersDialog();
    }
    folderView = e.target.value || null;
    render();
    scrollToToday();
  };
  document.getElementById("hint").textContent =
    "Drag ⠿ to reorder projects · click the color dot to recolor · ⓘ for progress and totals · ▸ to see tasks · red load = 3+ projects that week";
}

/* ---------- interactions ---------- */
left.addEventListener("click", (e) => {
  if (viewMode !== "over") return;
  const info = e.target.closest("[data-projinfo]");
  if (info) return openProjectInfo(info.dataset.projinfo);
  const ovt = e.target.closest("[data-ovtoggle]");
  if (ovt) {
    const id = ovt.dataset.ovtoggle;
    ovExpanded.has(id) ? ovExpanded.delete(id) : ovExpanded.add(id);
    return render();
  }
  const ot = e.target.closest("[data-opentask]");
  if (ot) {
    const [pid, tid] = ot.dataset.opentask.split(":");
    return openProject(pid, tid);
  }
  const open = e.target.closest("[data-open]");
  if (open) openProject(open.dataset.open);
});
right.addEventListener("click", (e) => {
  if (viewMode !== "over") return;
  const ot = e.target.closest("[data-opentask]");
  if (ot) {
    const [pid, tid] = ot.dataset.opentask.split(":");
    return openProject(pid, tid);
  }
  const open = e.target.closest("[data-open]");
  if (open) openProject(open.dataset.open);
});
left.addEventListener("change", (e) => {
  const inp = e.target.closest("[data-projcolor]");
  if (!inp) return;
  const p = STATE.projects[inp.dataset.projcolor];
  if (!p) return;
  p.color = inp.value;
  render();
});
left.addEventListener("input", (e) => {
  const inp = e.target.closest("[data-projcolor]");
  if (inp) inp.parentElement.style.background = inp.value;
});
left.addEventListener("pointerdown", (e) => {
  if (viewMode !== "over") return;
  const grip = e.target.closest("[data-projgrip]");
  if (!grip) return;
  e.preventDefault();
  const id = grip.dataset.projgrip;
  const rowEls = () => Array.from(left.querySelectorAll(".ov-row[data-ovrow]"));
  const src = rowEls().find((r) => r.dataset.ovrow === id);
  if (src) src.classList.add("dragging");
  document.body.style.userSelect = "none";
  let drop = null;
  const clearMarks = () => rowEls().forEach((r) => r.classList.remove("dropabove", "dropbelow"));
  function move(ev) {
    ev.preventDefault();
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const row = under && under.closest(".ov-row[data-ovrow]");
    clearMarks();
    drop = null;
    if (!row || !left.contains(row) || row.dataset.ovrow === id) return;
    const rect = row.getBoundingClientRect();
    const after = ev.clientY > rect.top + rect.height / 2;
    row.classList.add(after ? "dropbelow" : "dropabove");
    drop = { hid: row.dataset.ovrow, after };
  }
  function up() {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    clearMarks();
    if (src) src.classList.remove("dragging");
    document.body.style.userSelect = "";
    if (!drop) return;
    const ids = Object.keys(STATE.projects).filter((k) => k !== id);
    const at = ids.indexOf(drop.hid) + (drop.after ? 1 : 0);
    ids.splice(at, 0, id);
    reorderProjects(ids);
    fillProjects();
    render();
  }
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
});

/* ---------- project info: totals and progress graph ---------- */
function openProjectInfo(pid) {
  const p = STATE.projects[pid];
  recompute(p);
  const leaves = leafTasks(p);
  const done = leaves.filter(isDone).length;
  const over = leaves.filter(isOverdue).length;
  const hours = leaves.reduce((a, t) => a + (+t.hours || 0), 0);
  const cost = leaves.reduce((a, t) => a + (t._cost || 0), 0);
  const doneHours = leaves.reduce((a, t) => a + ((+t.hours || 0) * (t.progress || 0)) / 100, 0);
  const st = projectStatus(p);
  const sp = projSpan(p);
  const base = p.activeBaseline
    ? p.baselines.find((b) => b.id === p.activeBaseline)
    : p.baselines[p.baselines.length - 1];
  let graph = '<p class="empty-note">Add dates to see the progress graph.</p>';
  if (sp.s !== null) {
    const Wg = 460,
      Hg = 160,
      pad = 28;
    const t0 = sp.s,
      t1 = Math.max(sp.e, todayUTC);
    const X = (t) => pad + ((t - t0) / Math.max(DAY, t1 - t0)) * (Wg - pad - 8);
    const Y = (v) => Hg - pad - (v / 100) * (Hg - pad - 10);
    const pts = (fn) => {
      const out = [];
      for (let k = 0; k <= 40; k++) {
        const t = t0 + ((t1 - t0) * k) / 40;
        out.push(`${X(t).toFixed(1)},${Y(fn(Math.floor(t / DAY) * DAY)).toFixed(1)}`);
      }
      return out.join(" ");
    };
    const exp = pts((d) => expectedProgress(p, d));
    const bl = base ? pts((d) => expectedProgress(p, d, base.tasks)) : "";
    const tx = X(Math.min(todayUTC, t1));
    graph = `<svg class="pgraph" viewBox="0 0 ${Wg} ${Hg}" width="100%">
      ${[0, 50, 100].map((v) => `<line x1="${pad}" x2="${Wg - 8}" y1="${Y(v)}" y2="${Y(v)}" class="g-grid"/><text x="2" y="${Y(v) + 3}" class="g-lbl">${v}%</text>`).join("")}
      <polyline points="${exp}" class="g-exp"/>${bl ? `<polyline points="${bl}" class="g-base"/>` : ""}
      <line x1="${tx}" x2="${tx}" y1="6" y2="${Hg - pad}" class="g-today"/>
      <line x1="${pad}" y1="${Y(0)}" x2="${tx}" y2="${Y(st.act || 0)}" class="g-act"/><circle cx="${tx}" cy="${Y(st.act || 0)}" r="4" class="g-dot"/>
      <text x="${pad}" y="${Hg - 8}" class="g-lbl">${fmtShort(t0)}</text><text x="${Wg - 8}" y="${Hg - 8}" class="g-lbl" text-anchor="end">${fmtShort(t1)}</text></svg>
      <div class="legend"><span class="lg exp">Expected</span><span class="lg act">Current</span>${bl ? `<span class="lg base">Baseline “${escapeHtml(base.name)}”</span>` : ""}</div>`;
  }
  openDialog(
    p.name,
    `<div class="metrics">
      <div><b>${Math.round(st.act || 0)}%</b><span>complete</span></div>
      <div><b>${Math.round(st.exp || 0)}%</b><span>expected today</span></div>
      <div><b class="stat ${st.cls}">${st.label}</b><span>status</span></div>
      <div><b>${done}/${leaves.length}</b><span>tasks done</span></div>
      <div><b>${over}</b><span>overdue</span></div>
      <div><b>${fmtNum(hours) || 0}</b><span>est. hours${hours ? ` (${fmtNum(doneHours)} done)` : ""}</span></div>
      <div><b>${money(cost) || "—"}</b><span>est. cost</span></div>
      <div><b>${sp.s !== null ? fmtShort(sp.s) + " – " + fmtShort(sp.e) : "—"}</b><span>dates</span></div>
    </div>${graph}
    <div class="dlg-actions"><button class="tool" id="piOpen">Open sheet</button><button class="tool" id="piClose" data-close>Close</button></div>`,
    (d) => {
      d.querySelector("#piOpen").onclick = () => {
        closeDialog();
        openProject(pid);
      };
    },
    { wide: true, noFocus: true },
  );
}
