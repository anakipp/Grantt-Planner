/* =====================================================================
   commands.js — Search & commands palette (Ctrl/⌘+K) and keyboard
   shortcuts.
   ===================================================================== */

function commandList() {
  const cmds = [
    ["View: Sheet", () => setView("sheet")],
    ["View: All projects", () => setView("over")],
    ["View: Team workload", () => setView("team")],
    ["View: Board", () => setView("board")],
    ["New project…", () => openNewProjectDialog()],
    ["New project from template…", () => openNewProjectDialog(true)],
    ["Duplicate project…", openDuplicateDialog],
    ["Save project as template…", saveAsTemplate],
    ["Rename project…", renameProject],
    ["Delete project…", deleteProject],
    ["Project folders…", openFoldersDialog],
    ["Add task", addTask],
    ["Add section", () => addSection()],
    ["Create baseline…", saveBaseline],
    ["Show / hide critical path", () => ((showCritical = !showCritical), render())],
    ["Show / hide workload", () => ((showWorkload = !showWorkload), render())],
    ["Show / hide minimap", () => ((showMinimap = !showMinimap), render())],
    ["Filter tasks…", openFilterDialog],
    ["Clear filter", () => ((filter = emptyFilter()), render())],
    ["Sort by date / manual", toggleSort],
    ["Columns: show / hide…", () => columnsMenu(document.getElementById("mColumns"))],
    ["Working days & holidays…", openWorkdaysDialog],
    ["People & resources…", openPeopleDialog],
    ["Custom fields…", openFieldsDialog],
    ["Bar colors…", openColorsDialog],
    ["Auto-schedule from a date…", openAutoScheduleDialog],
    ["Export: all data backup (JSON)", exportJSON],
    ["Import data (add or replace)…", () => document.getElementById("importFile").click()],
    ["Export: Excel spreadsheet…", () => openSpreadsheetDialog("xlsx")],
    ["Export: CSV…", () => openSpreadsheetDialog("csv")],
    ["Export: image (PNG)…", () => openImageDialog("png")],
    ["Print / PDF…", () => openImageDialog("pdf")],
    ["Import tasks from CSV…", openCsvImportDialog],
    [
      "Toggle dark mode",
      () => ((STATE.settings.dark = !STATE.settings.dark), applyTheme(), render()),
    ],
    ["Jump to today", scrollToToday],
    ["Undo", undo],
    ["Redo", redo],
  ];
  return cmds.map(([label, run]) => ({ label, run, kind: "Command" }));
}
function openPalette() {
  closeMenu();
  const projects = Object.values(STATE.projects).map((p) => ({
    label: p.name,
    kind: "Project",
    run: () => openProject(p.id),
  }));
  const taskItems = [];
  Object.values(STATE.projects).forEach((p) =>
    p.tasks.forEach((t) => {
      if (t.level > 0)
        taskItems.push({
          label: t.name,
          kind: "Task · " + p.name,
          run: () => openProject(p.id, t.id),
        });
    }),
  );
  const all = [...projects, ...commandList(), ...taskItems];
  openDialog(
    "Search & commands",
    `<input type="text" id="cpIn" placeholder="Search projects, tasks and commands…" autocomplete="off"><div class="cp-list" id="cpList"></div><p class="empty-note">↑ ↓ to move · Enter to run · Esc to close</p>`,
    (d) => {
      const inp = d.querySelector("#cpIn"),
        listEl = d.querySelector("#cpList");
      let hits = [],
        k = 0;
      const draw = () => {
        const q = inp.value.trim().toLowerCase();
        hits = (
          q
            ? all.filter(
                (x) => x.label.toLowerCase().includes(q) || x.kind.toLowerCase().includes(q),
              )
            : all.filter((x) => x.kind !== "Task" && !x.kind.startsWith("Task"))
        ).slice(0, 40);
        k = Math.min(k, Math.max(0, hits.length - 1));
        listEl.innerHTML =
          hits
            .map(
              (h, i) =>
                `<div class="cp-item ${i === k ? "on" : ""}" data-cp="${i}"><span>${escapeHtml(h.label)}</span><span class="cp-kind">${escapeHtml(h.kind)}</span></div>`,
            )
            .join("") || '<p class="empty-note">Nothing found.</p>';
        const on = listEl.querySelector(".on");
        if (on) on.scrollIntoView({ block: "nearest" });
      };
      const run = (i) => {
        const h = hits[i];
        if (!h) return;
        closeDialog();
        h.run();
      };
      inp.oninput = () => {
        k = 0;
        draw();
      };
      inp.onkeydown = (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          k = Math.min(hits.length - 1, k + 1);
          draw();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          k = Math.max(0, k - 1);
          draw();
        } else if (e.key === "Enter") {
          e.preventDefault();
          run(k);
        } else if (e.key === "Escape") closeDialog();
      };
      listEl.onclick = (e) => {
        const it = e.target.closest("[data-cp]");
        if (it) run(+it.dataset.cp);
      };
      draw();
    },
  );
}
function toggleSort() {
  const p = proj();
  p.sort = p.sort === "date" ? "manual" : "date";
  render();
}

/* ---------- keyboard ---------- */
document.addEventListener("keydown", (e) => {
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  if (mod && k === "k") {
    e.preventDefault();
    if (document.getElementById("overlay").classList.contains("on")) closeDialog();
    else openPalette();
    return;
  }
  if (e.key === "Escape" && document.getElementById("overlay").classList.contains("on")) {
    closeDialog();
    return;
  }
  const el = document.activeElement;
  const typing =
    el &&
    (el.tagName === "INPUT" ||
      el.tagName === "SELECT" ||
      el.tagName === "TEXTAREA" ||
      el.isContentEditable);
  if (typing || document.getElementById("overlay").classList.contains("on")) return;
  if (mod && k === "z") {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (mod && k === "y") {
    e.preventDefault();
    redo();
    return;
  }
  if (viewMode !== "sheet" && viewMode !== "board") return;
  if (mod && k === "c" && selected.size) {
    e.preventDefault();
    copySelected();
    return;
  }
  if (mod && k === "v" && clipboard) {
    e.preventDefault();
    pasteClipboard();
    return;
  }
  if (mod && k === "d" && selected.size) {
    e.preventDefault();
    duplicateSelected();
    return;
  }
  if (mod && k === "a" && viewMode === "sheet") {
    e.preventDefault();
    selected = new Set(
      displayRows()
        .filter((r) => r.kind === "task")
        .map((r) => r.t.id),
    );
    selectedId = [...selected][0] || null;
    render();
    return;
  }
  if (mod || e.altKey) return;
  if (e.key === "Tab" && selected.size && viewMode === "sheet") {
    e.preventDefault();
    indentSelected(e.shiftKey ? -1 : 1);
  } else if (e.key === "Enter" && viewMode === "sheet") {
    e.preventDefault();
    if (e.shiftKey && selectedId) addSubtask(selectedId);
    else addTask();
  } else if ((e.key === "Delete" || e.key === "Backspace") && selected.size) {
    e.preventDefault();
    deleteTasks([...selected]);
  } else if (e.key === "Escape" && selected.size) {
    clearSelection();
    render();
  } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && viewMode === "sheet") {
    const rows = displayRows().filter((r) => r.kind === "task");
    if (!rows.length) return;
    e.preventDefault();
    let i = rows.findIndex((r) => r.t.id === selectedId);
    i = i < 0 ? 0 : clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, rows.length - 1);
    if (e.shiftKey && anchorId) {
      selected.add(rows[i].t.id);
      selectedId = rows[i].t.id;
    } else selectOnly(rows[i].t.id);
    render();
  } else if (e.key === " " && selectedId && viewMode === "sheet") {
    const t = taskById(selectedId);
    if (t && !t.summary) {
      e.preventDefault();
      toggleDone(t);
      render();
    }
  }
});
