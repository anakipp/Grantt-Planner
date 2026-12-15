/* =====================================================================
   main.js — wires the toolbar buttons, the minimap, and starts the app.
   ===================================================================== */

const $id = (id) => document.getElementById(id);

$id("vSheet").onclick = () => setView("sheet");
$id("vOver").onclick = () => setView("over");
$id("vTeam").onclick = () => setView("team");
$id("vBoard").onclick = () => setView("board");
$id("projSel").onchange = (e) => {
  STATE.current = e.target.value;
  clearSelection();
  render();
  if (viewMode === "sheet") scroll.scrollLeft = 0;
};
$id("renameProj").onclick = renameProject;
$id("projMenu").onclick = (e) => projectMenu(e.currentTarget);
$id("cmdBtn").onclick = openPalette;
$id("undoBtn").onclick = undo;
$id("redoBtn").onclick = redo;
$id("mExport").onclick = (e) => exportMenu(e.currentTarget);
$id("mBaselines").onclick = (e) => baselinesMenu(e.currentTarget);
$id("mOptions").onclick = (e) => optionsMenu(e.currentTarget);
$id("mColumns").onclick = (e) => columnsMenu(e.currentTarget);
$id("mSegments").onclick = (e) => segmentsMenu(e.currentTarget);
$id("bFilter").onclick = openFilterDialog;
$id("bSort").onclick = toggleSort;
$id("bCritical").onclick = () => {
  showCritical = !showCritical;
  render();
  if (showCritical && !critSet.size)
    toast("No critical path yet: link tasks so one waits for another.");
};
$id("bWorkload").onclick = () => {
  showWorkload = !showWorkload;
  render();
};
$id("bMinimap").onclick = () => {
  showMinimap = !showMinimap;
  render();
};
$id("addTask").onclick = addTask;
$id("addSection").onclick = () => addSection();
$id("zoomIn").onclick = () => zoomStep(1);
$id("zoomOut").onclick = () => zoomStep(-1);
$id("zoomPct").onclick = () => setZoom(100);
$id("bDays").onclick = () => setZoom(Math.max(100, zoom >= 100 ? zoom : 100));
$id("bWeeks").onclick = () => setZoom(33);

const ds = $id("datestamp");
ds.textContent = fmtLong(todayUTC);
ds.onclick = scrollToToday;

/* ---------- minimap ---------- */
const mm = $id("minimap");
function drawMinimap() {
  const on = showMinimap && viewMode !== "board" && MM.width > 0;
  mm.classList.toggle("on", on);
  if (!on) return;
  const dpr = window.devicePixelRatio || 1;
  const Wc = 240,
    Hc = 90;
  mm.width = Wc * dpr;
  mm.height = Hc * dpr;
  const g = mm.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = STATE.settings.dark ? "#262a28" : "#fff";
  g.fillRect(0, 0, Wc, Hc);
  const sx = Wc / MM.width;
  const rowH = Math.max(1, Math.min(4, (Hc - 8) / Math.max(1, MM.rows)));
  MM.bars.forEach((b) => {
    g.fillStyle = b.col;
    g.fillRect(b.x * sx, 4 + b.k * rowH, Math.max(1, b.w * sx), Math.max(1, rowH - 1));
  });
  if (lastRange.xOf && todayUTC >= lastRange.start && todayUTC <= lastRange.end) {
    g.fillStyle = cssVar("--red");
    g.fillRect(lastRange.xOf(todayUTC) * sx, 0, 1, Hc);
  }
  const vw = timelineViewWidth();
  g.strokeStyle = cssVar("--ink");
  g.lineWidth = 1.5;
  g.strokeRect(scroll.scrollLeft * sx + 0.75, 0.75, Math.max(6, vw * sx) - 1.5, Hc - 1.5);
}
scroll.addEventListener("scroll", () => showMinimap && drawMinimap(), { passive: true });
mm.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const go = (ev) => {
    const r = mm.getBoundingClientRect();
    const frac = (ev.clientX - r.left) / r.width;
    scroll.scrollLeft = Math.max(0, frac * MM.width - timelineViewWidth() / 2);
    const fy = (ev.clientY - r.top) / r.height;
    scroll.scrollTop = Math.max(0, fy * scroll.scrollHeight - scroll.clientHeight / 2);
  };
  go(e);
  const up = () => {
    document.removeEventListener("pointermove", go);
    document.removeEventListener("pointerup", up);
  };
  document.addEventListener("pointermove", go);
  document.addEventListener("pointerup", up);
});

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 150);
});

/* ---------- start ---------- */
applyTheme();
fillProjects();
render();

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
