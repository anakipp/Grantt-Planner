/* =====================================================================
   board.js — Board view: the open project's tasks as cards in columns
   (To do / Doing / Done, or one column per section). Drag cards to move.
   ===================================================================== */

const STATUS_COLS = [
  { key: "todo", label: "To do", test: (t) => (t.progress || 0) === 0 },
  { key: "doing", label: "Doing", test: (t) => (t.progress || 0) > 0 && (t.progress || 0) < 100 },
  { key: "done", label: "Done", test: (t) => (t.progress || 0) >= 100 },
];
function boardColumns(p) {
  const arr = p.tasks;
  // cards = top-level tasks (level 1); their subtasks show as a checklist
  const cards = arr
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.level === 1 && matchesBoardFilter(arr, t));
  if (boardGroup === "status")
    return STATUS_COLS.map((c) => ({
      key: c.key,
      label: c.label,
      cards: cards.filter(({ t }) => c.test(t)),
    }));
  const cols = [];
  arr.forEach((t, i) => {
    if (t.level !== 0) return;
    const ds = new Set(descendantsIn(arr, i));
    cols.push({ key: t.id, label: t.name, sec: t, cards: cards.filter(({ i: k }) => ds.has(k)) });
  });
  const orphans = cards.filter(({ i }) => !sectionOf(arr, i));
  if (orphans.length) cols.unshift({ key: "__none", label: "No section", cards: orphans });
  return cols;
}
function matchesBoardFilter(arr, t) {
  if (!filterActive()) return true;
  if (!t.summary) return matchesFilter(t);
  const i = arr.indexOf(t);
  return descendantsIn(arr, i).some((j) => matchesFilter(arr[j]));
}
function renderBoard() {
  const p = proj();
  autoSchedule(p);
  recompute(p);
  MM = { bars: [], rows: 0, width: 0 };
  right.style.width = "0px";
  right.innerHTML = "";
  left.style.width = "";
  const cols = boardColumns(p);
  const arr = p.tasks;
  let h = `<div class="board-bar"><span class="empty-note">Group by</span><div class="viewtoggle small"><button data-bgroup="status" class="${boardGroup === "status" ? "on" : ""}">Status</button><button data-bgroup="section" class="${boardGroup === "section" ? "on" : ""}">Section</button></div></div><div class="board">`;
  cols.forEach((c) => {
    h += `<div class="bcol" data-bcol="${c.key}"><div class="bcol-head"><b>${escapeHtml(c.label)}</b><span>${c.cards.length}</span></div><div class="bcards">`;
    c.cards.forEach(({ t, i }) => {
      const col = barColor(p, t, i);
      const kids = descendantsIn(arr, i)
        .map((j) => arr[j])
        .filter((k) => !k.summary);
      const due = t.end ? fmtShort(parse(t.end)) : "";
      h += `<div class="card ${selected.has(t.id) ? "sel" : ""}" data-card="${t.id}" style="--cc:${col}">
        <div class="card-top"><span class="tick ${isDone(t) ? "on" : ""}" data-btick="${t.id}">${isDone(t) ? "✓" : ""}</span><span class="card-name">${t.milestone ? "◆ " : ""}${escapeHtml(t.name)}</span></div>
        <div class="card-meta">${due ? `<span class="${isOverdue(t) ? "over" : ""}">${t.milestone ? "" : "Due "}${due}</span>` : ""}${t.hours || t._hours ? `<span>${fmtNum(t.summary ? t._hours : t.hours)}h</span>` : ""}${t.priority ? `<span class="lvl pl${t.priority}">P${t.priority}</span>` : ""}${t.tags.map((g) => `<span class="tag">${escapeHtml(g)}</span>`).join("")}<span class="achips">${t.assignees.map((m) => memberChip(m)).join("")}</span></div>
        <div class="card-prog"><div style="width:${t.progress || 0}%;background:${col}"></div></div>
        ${kids.length ? `<div class="card-subs">${kids.map((k) => `<label><span class="tick sm ${isDone(k) ? "on" : ""}" data-btick="${k.id}">${isDone(k) ? "✓" : ""}</span>${escapeHtml(k.name)}</label>`).join("")}</div>` : ""}
      </div>`;
    });
    h += `</div><button class="badd" data-badd="${c.key}">+ Add card</button></div>`;
  });
  h += "</div>";
  left.innerHTML = h;
  document.getElementById("hint").textContent =
    "Drag cards between columns · tick a box to complete · click a card for details";
}

left.addEventListener("click", (e) => {
  if (viewMode !== "board") return;
  const g = e.target.closest("[data-bgroup]");
  if (g) {
    boardGroup = g.dataset.bgroup;
    return render();
  }
  const tk = e.target.closest("[data-btick]");
  if (tk) {
    const t = taskById(tk.dataset.btick);
    if (t.summary) {
      const i = indexOf(t.id);
      const target = isDone(t) ? 0 : 100;
      descendants(i).forEach((j) => !tasks()[j].summary && (tasks()[j].progress = target));
    } else toggleDone(t);
    return render();
  }
  const add = e.target.closest("[data-badd]");
  if (add) return boardAdd(add.dataset.badd);
  const card = e.target.closest("[data-card]");
  if (card && !boardDragged) {
    selectOnly(card.dataset.card);
    renderDetails(true);
    render();
  }
});
function boardAdd(colKey) {
  const name = prompt("Card name:", "New task");
  if (!name) return;
  const p = proj();
  const nt = T(name.trim() || "New task", 1, newTaskDates(null));
  if (boardGroup === "status") {
    nt.progress = colKey === "done" ? 100 : colKey === "doing" ? 50 : 0;
    const si = currentSectionIndex();
    if (si < 0) p.tasks.push(nt);
    else p.tasks.splice(si + 1 + descendants(si).length, 0, nt);
  } else {
    const si = indexOf(colKey);
    if (si < 0) p.tasks.push(nt);
    else p.tasks.splice(si + 1 + descendants(si).length, 0, nt);
  }
  render();
}
/** Moving a card: status columns change progress; section columns move the task. */
function boardDrop(id, colKey) {
  const p = proj();
  const arr = p.tasks;
  const t = taskById(id);
  const i = indexOf(id);
  const block = [i, ...descendants(i)];
  if (boardGroup === "status") {
    const setLeaf = (k, v) => !k.summary && (k.progress = v);
    if (colKey === "done") block.forEach((j) => setLeaf(arr[j], 100));
    else if (colKey === "todo") block.forEach((j) => setLeaf(arr[j], 0));
    else
      block.forEach(
        (j) =>
          arr[j].summary ||
          ((arr[j].progress || 0) === 0 || (arr[j].progress || 0) >= 100
            ? (arr[j].progress = 50)
            : 0),
      );
  } else {
    if (colKey === "__none") return;
    const moved = arr.splice(i, block.length);
    const si = arr.findIndex((x) => x.id === colKey);
    if (si < 0) {
      arr.splice(i, 0, ...moved);
      return;
    }
    arr.splice(si + 1 + descendantsIn(arr, si).length, 0, ...moved);
    void t;
  }
  render();
}
let boardDragged = false;
left.addEventListener("pointerdown", (e) => {
  if (viewMode !== "board") return;
  const card = e.target.closest("[data-card]");
  if (!card || e.target.closest("[data-btick]")) return;
  const id = card.dataset.card;
  const sx = e.clientX,
    sy = e.clientY;
  let ghost = null;
  boardDragged = false;
  function move(ev) {
    if (!ghost) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      ghost = card.cloneNode(true);
      ghost.classList.add("ghostcard");
      ghost.style.width = card.offsetWidth + "px";
      document.body.appendChild(ghost);
      card.classList.add("dragging");
      boardDragged = true;
    }
    ev.preventDefault();
    ghost.style.left = ev.clientX - 20 + "px";
    ghost.style.top = ev.clientY - 14 + "px";
    left.querySelectorAll(".bcol").forEach((c) => c.classList.remove("over"));
    ghost.style.display = "none";
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    ghost.style.display = "";
    const col = under && under.closest(".bcol");
    if (col) col.classList.add("over");
  }
  function up(ev) {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    if (!ghost) return;
    ghost.style.display = "none";
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    ghost.remove();
    const col = under && under.closest(".bcol");
    if (col) boardDrop(id, col.dataset.bcol);
    else render();
    setTimeout(() => (boardDragged = false), 0);
  }
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
});
