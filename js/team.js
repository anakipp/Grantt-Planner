/* =====================================================================
   team.js — the Team (workload) view: one lane per person or resource,
   hours per day against their capacity, time off, and drag to reschedule.
   ===================================================================== */

let teamScope = "all"; // "all" projects or just the "project" that's open

function renderTeam() {
  const projects = teamScope === "all" ? Object.values(STATE.projects) : [proj()];
  projects.forEach((p) => recompute(p));
  const pkeys = Object.keys(STATE.projects);
  const byMember = new Map();
  const unassigned = [];
  projects.forEach((p) =>
    p.tasks.forEach((t) => {
      if (t.summary || !t.start || !matchesFilter(t)) return;
      const item = { t, p, pi: pkeys.indexOf(p.id) };
      if (!t.assignees.length) unassigned.push(item);
      t.assignees.forEach((mid) => {
        if (!byMember.has(mid)) byMember.set(mid, []);
        byMember.get(mid).push(item);
      });
    }),
  );
  const members = STATE.members
    .filter((m) => byMember.has(m.id) || (teamScope === "all" && !filterActive()))
    .sort(
      (a, b) =>
        (a.kind === "person" ? 0 : 1) - (b.kind === "person" ? 0 : 1) ||
        a.name.localeCompare(b.name),
    );
  const lanesDef = members.map((m) => ({ m, items: byMember.get(m.id) || [] }));
  if (unassigned.length) lanesDef.push({ m: null, items: unassigned });

  const allLeaves = lanesDef.flatMap((l) => l.items.map((x) => x.t));
  left.style.width = "";
  const { s: start, e: end } = extentOf(allLeaves, true);
  const total = days(start, end),
    W = total * dayWidth;
  const xOf = (t) => Math.round(((t - start) / DAY) * dayWidth);
  lastRange = { start, end, xOf };
  MM = { bars: [], rows: 0, width: W };
  const load = workload(projects);

  // top strip: total hours per week (or task count when nobody has hours)
  const anyHours = allLeaves.some((t) => t.hours);
  const weeks = [];
  for (let t = start; t <= end; t = addDays(t, 7)) weeks.push(t);
  const totals = weeks.map((wk) => {
    const we = addDays(wk, 6);
    if (anyHours) {
      let h = 0;
      load.forEach((mm) => mm.forEach((v, d) => d >= wk && d <= we && (h += v)));
      return h;
    }
    return allLeaves.filter(
      (t) => (t.progress || 0) < 100 && parse(t.start) <= we && parse(t.end) >= wk,
    ).length;
  });
  const maxT = Math.max(1, ...totals);
  let top = '<div class="loadrow">';
  weeks.forEach((wk, k) => {
    const h = Math.round((totals[k] / maxT) * 38);
    const x = xOf(wk);
    const w = 7 * dayWidth - 1;
    if (totals[k] > 0)
      top += `<div class="loadbar" style="left:${x}px;width:${w}px;height:${h}px;background:${cssVar("--summary")};opacity:.5"></div>`;
    top += `<div class="loadnum" style="left:${x}px;width:${w}px">${totals[k] ? fmtNum(totals[k], 0) : ""}</div>`;
  });
  top += "</div>";

  const scopeSel = `<select id="teamScope" class="ov-folder"><option value="all" ${teamScope === "all" ? "selected" : ""}>Team · all projects</option><option value="project" ${teamScope === "project" ? "selected" : ""}>Team · ${escapeHtml(proj().name)}</option></select>`;
  let lh = `<div class="loadhead">${scopeSel}</div><div class="loadlabel">${anyHours ? "Hours / week" : "Active tasks / week"} → <button class="iconbtn" id="teamPeople" title="People & resources: rates, capacity, time off">⚙</button></div>`;
  let lanes = "";
  let row = 0;
  lanesDef.forEach(({ m, items }) => {
    const key = m ? m.id : "__none";
    const label = m ? m.name : "Unassigned";
    const over = items.filter((x) => isOverdue(x.t)).length;
    const projCount = new Set(items.map((x) => x.p.id)).size;
    const hrs = items.reduce((a, x) => a + (x.t.hours ? x.t.hours / x.t.assignees.length : 0), 0);
    const expanded = teamExpanded.has(key);
    const caret = `<span class="disc" data-teamtoggle="${key}">${expanded ? "▾" : "▸"}</span>`;
    const chip = m ? memberChip(m.id) : "";
    const kind = m && m.kind !== "person" ? ` · ${MEMBER_KINDS[m.kind]}` : "";
    lh += `<div class="ov-row" data-teamrow="${key}"><div class="ov-rowin">${caret}${chip}<div class="ov-txt">
        <div class="ov-name">${escapeHtml(label)}</div>
        <div class="ov-meta">${items.length} task${items.length === 1 ? "" : "s"} · ${projCount} project${projCount === 1 ? "" : "s"}${hrs ? ` · ${fmtNum(hrs)}h` : ""}${kind}${over ? ` · <span class="over">${over} overdue</span>` : ""}</div></div></div></div>`;
    let segs = "";
    items.forEach(({ t, p, pi }) => {
      const col = t.color || projColor(p, pi);
      const x = xOf(parse(t.start));
      const w = Math.max(dayWidth - 1, days(parse(t.start), parse(t.end)) * dayWidth - 1);
      MM.bars.push({ x, w, k: row, col });
      segs += `<div class="ovseg" style="left:${x}px;width:${w}px;background:${col};opacity:${isOverdue(t) ? 0.45 : 1}" title="${escapeHtml(t.name)} · ${escapeHtml(p.name)}"></div>`;
    });
    // daily hours vs capacity, or the old 2+/3+ overlap band when there are no hours
    let band = "";
    if (m)
      band = `<div class="wl-strip">${workloadCells(m, load.get(m.id), start, end, xOf, null)}</div>`;
    if (!m || !load.get(m.id)) {
      const active = items.filter((x) => (x.t.progress || 0) < 100);
      let run = null;
      const flush = () => {
        if (run && run.lvl > 0)
          band += `<div class="overload" style="left:${xOf(run.s)}px;width:${xOf(addDays(run.end, 1)) - xOf(run.s)}px;background:${run.lvl === 2 ? cssVar("--red") : cssVar("--c1")}"></div>`;
      };
      for (let d = start; d <= end; d = addDays(d, 1)) {
        const c = active.reduce(
          (a, x) => a + (parse(x.t.start) <= d && parse(x.t.end) >= d ? 1 : 0),
          0,
        );
        const lvl = c >= 3 ? 2 : c === 2 ? 1 : 0;
        if (run && run.lvl === lvl) run.end = d;
        else {
          flush();
          run = { s: d, end: d, lvl };
        }
      }
      flush();
    }
    lanes += `<div class="ovlane" data-teamlane="${key}">${segs}${band}</div>`;
    row++;
    if (expanded) {
      items.forEach(({ t, p, pi }) => {
        const col = t.color || projColor(p, pi);
        lh += `<div class="ov-sub lvl1" data-opentask="${p.id}:${t.id}"><span class="nm">${escapeHtml(t.name)} · <span style="color:${col}">${escapeHtml(p.name)}</span></span></div>`;
        const x = xOf(parse(t.start)),
          w = Math.max(dayWidth - 2, days(parse(t.start), parse(t.end)) * dayWidth - 2);
        const fillW = Math.round((w * (t.progress || 0)) / 100);
        lanes += `<div class="dtrow" data-teamtask="${p.id}:${t.id}">
          <div class="dbar drag" data-tbar="${p.id}:${t.id}" style="left:${x}px;width:${w}px;background:${col};opacity:${isOverdue(t) ? 0.55 : 1}" title="Drag to reschedule"><div class="dfill" style="width:${fillW}px;background:${shade(col, -45)}"></div></div>
          <div class="dlabel" style="left:${x + w}px">${escapeHtml(t.name)}${t.hours ? " · " + fmtNum(t.hours) + "h" : ""}</div></div>`;
        row++;
      });
    }
  });
  if (!lanesDef.length) {
    lh += `<div class="ov-row"><div class="ov-txt"><div class="ov-name">No tasks yet</div></div></div>`;
    lanes += '<div class="ovlane"></div>';
  }
  MM.rows = row;
  left.innerHTML = lh;
  right.style.width = W + "px";
  right.innerHTML =
    buildHeader(start, end, xOf, null) +
    `<div class="canvas">${buildBg(start, end, xOf, null)}${todayLine(start, end, xOf)}${top}${lanes}</div>`;
  document.getElementById("teamScope").onchange = (e) => {
    teamScope = e.target.value;
    render();
    scrollToToday();
  };
  document.getElementById("teamPeople").onclick = openPeopleDialog;
  document.getElementById("hint").textContent =
    "Numbers = hours that day (red = over capacity) · hatched = time off · ▸ to see tasks, drag them to reschedule · double-click a lane to add a task";
}

left.addEventListener("click", (e) => {
  if (viewMode !== "team") return;
  const tt = e.target.closest("[data-teamtoggle]");
  if (tt) {
    const id = tt.dataset.teamtoggle;
    teamExpanded.has(id) ? teamExpanded.delete(id) : teamExpanded.add(id);
    return render();
  }
  const ot = e.target.closest("[data-opentask]");
  if (ot) {
    const [pid, tid] = ot.dataset.opentask.split(":");
    openProject(pid, tid);
  }
});
// drag a task bar in an expanded lane to move its dates
right.addEventListener("pointerdown", (e) => {
  if (viewMode !== "team") return;
  const bar = e.target.closest("[data-tbar]");
  if (!bar) return;
  e.preventDefault();
  const [pid, tid] = bar.dataset.tbar.split(":");
  const p = STATE.projects[pid];
  const t = taskById(tid, p);
  const followers = STATE.settings.keepLag ? successorsOf([tid], p) : [];
  const orig = {};
  [tid, ...followers].forEach((x) => {
    const k = taskById(x, p);
    if (k && k.start) orig[x] = [parse(k.start), parse(k.end)];
  });
  const sx = e.clientX;
  let moved = false;
  holdHistory();
  function move(ev) {
    const dd = Math.round((ev.clientX - sx) / dayWidth);
    if (!moved && !dd) return;
    moved = true;
    Object.entries(orig).forEach(([x, [os, oe]]) => {
      const k = taskById(x, p);
      k.start = fmtISO(addDays(os, dd));
      k.end = fmtISO(addDays(oe, dd));
    });
    autoSchedule(p);
    const keep = scroll.scrollLeft;
    render();
    scroll.scrollLeft = keep;
  }
  function up() {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    releaseHistory();
    if (!moved) openProject(pid, tid);
  }
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
});
// double-click an empty spot in a person's lane: new task for them on that day
right.addEventListener("dblclick", (e) => {
  if (viewMode !== "team") return;
  const lane = e.target.closest("[data-teamlane]");
  if (!lane) return;
  const rr = right.getBoundingClientRect();
  const day = lastRange.start + Math.floor((e.clientX - rr.left) / dayWidth) * DAY;
  const mid = lane.dataset.teamlane;
  const name = prompt(`New task in "${proj().name}" on ${fmtLong(day)}:`, "New task");
  if (!name) return;
  const p = proj();
  const si = currentSectionIndex();
  const st = nextWork(p, day);
  const nt = T(name.trim() || "New task", 1, { start: fmtISO(st), end: fmtISO(addWork(p, st, 2)) });
  if (mid !== "__none") nt.assignees = [mid];
  if (si < 0) p.tasks.push(nt);
  else p.tasks.splice(si + 1 + descendants(si).length, 0, nt);
  const keep = scroll.scrollLeft;
  render();
  scroll.scrollLeft = keep;
  toast(`Added "${nt.name}" to ${p.name}`);
});
