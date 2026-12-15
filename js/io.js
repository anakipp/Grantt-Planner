/* =====================================================================
   io.js — getting data in and out: JSON backup (import adds or
   replaces), Excel / CSV export, CSV import with a template, PNG image
   and Print / PDF with options.
   ===================================================================== */

function exportMenu(anchor) {
  openMenu(anchor, [
    { heading: "Move data between devices" },
    { label: "Export all data (backup file)", hint: ".json", action: exportJSON },
    {
      label: "Import data…",
      hint: "add or replace",
      action: () => document.getElementById("importFile").click(),
    },
    { sep: true },
    { heading: "Share this project" },
    { label: "Spreadsheet (Excel)…", hint: ".xlsx", action: () => openSpreadsheetDialog("xlsx") },
    { label: "Spreadsheet (CSV)…", hint: ".csv", action: () => openSpreadsheetDialog("csv") },
    { label: "Image…", hint: ".png", action: () => openImageDialog("png") },
    { label: "Print / PDF…", action: () => openImageDialog("pdf") },
    { sep: true },
    { heading: "Bring tasks in" },
    { label: "Import tasks from CSV…", action: openCsvImportDialog },
  ]);
}

/* ---------- JSON backup ---------- */
function exportJSON() {
  const data = JSON.stringify(STATE, (k, v) => (k[0] === "_" ? undefined : v), 2);
  downloadBlob(new Blob([data], { type: "application/json" }), "schedule-" + stamp() + ".json");
}
document.getElementById("importFile").onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    let s = null;
    try {
      s = JSON.parse(r.result);
    } catch (err) {
      s = null;
    }
    e.target.value = ""; // allow importing the same file again later
    if (!s || !s.projects || typeof s.projects !== "object" || !Object.keys(s.projects).length)
      return alert("Could not read that file.");
    openImportChoice(s, f.name);
  };
  r.readAsText(f);
};
function openImportChoice(s, fname) {
  const n = Object.keys(STATE.projects).length,
    m = Object.keys(s.projects).length;
  const names = Object.values(s.projects)
    .map((p) => escapeHtml(p.name))
    .join(", ");
  openDialog(
    "Import data",
    `<p><b>${escapeHtml(fname)}</b> has ${m} project${m === 1 ? "" : "s"}: ${names}.</p>
    <label class="choice"><input type="radio" name="imode" value="add" checked><span><b>Add to my projects</b><br><span class="empty-note">Keeps your ${n} project${n === 1 ? "" : "s"} and adds these alongside. People, fields, folders and templates are merged by name. Good for bringing in someone else's plan.</span></span></label>
    <label class="choice"><input type="radio" name="imode" value="replace"><span><b>Replace everything</b><br><span class="empty-note">Your current ${n} project${n === 1 ? "" : "s"} on this device are swapped for the file's. Good for moving your own data to a new device.</span></span></label>
    <div class="dlg-actions"><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="imGo">Import</button></div>`,
    (d) => {
      d.querySelector("#imGo").onclick = () => {
        const mode = d.querySelector('[name="imode"]:checked').value;
        closeDialog();
        if (mode === "replace") {
          UID = 1;
          STATE = normalize(s);
          toast("Replaced with " + m + " project" + (m === 1 ? "" : "s") + " — undo is available.");
        } else {
          const added = mergeImport(s);
          toast(`Added ${added} project${added === 1 ? "" : "s"} — undo is available.`);
        }
        clearSelection();
        folderView = null;
        applyTheme();
        fillProjects();
        render();
      };
    },
  );
}
/** Add another file's projects to ours, with fresh ids so nothing collides. */
function mergeImport(src) {
  const saveUID = UID;
  UID = 1;
  src = normalize(JSON.parse(JSON.stringify(src)));
  UID = Math.max(saveUID, UID);
  // members: match by name, else add
  const mMap = {};
  src.members.forEach((m) => {
    let mine = STATE.members.find((x) => x.name.toLowerCase() === m.name.toLowerCase());
    if (!mine) {
      mine = Object.assign({}, m, { id: genId("m") });
      STATE.members.push(mine);
    }
    mMap[m.id] = mine.id;
  });
  // fields: match by name + type, else add
  const fMap = {};
  src.fields.forEach((f) => {
    let mine = STATE.fields.find(
      (x) => x.name.toLowerCase() === f.name.toLowerCase() && x.type === f.type,
    );
    if (!mine) {
      mine = Object.assign({}, f, { id: genId("f") });
      STATE.fields.push(mine);
    } else if (f.type === "dropdown")
      mine.options = [...new Set([...(mine.options || []), ...(f.options || [])])];
    fMap[f.id] = mine.id;
  });
  const remapTasks = (list) => {
    const copy = cloneTasks(list);
    copy.forEach((t) => {
      t.assignees = t.assignees.map((a) => mMap[a]).filter(Boolean);
      const c = {};
      Object.entries(t.custom || {}).forEach(([k, v]) => fMap[k] && (c[fMap[k]] = v));
      t.custom = c;
    });
    return copy;
  };
  const pMap = {};
  const names = new Set(Object.values(STATE.projects).map((p) => p.name));
  let added = 0;
  Object.values(src.projects).forEach((p) => {
    const oldIds = p.tasks.map((t) => t.id);
    const np = Object.assign({}, p, { id: genId("p") });
    np.tasks = remapTasks(p.tasks);
    // keep baselines pointing at the new task ids
    const tMap = Object.fromEntries(oldIds.map((id, k) => [id, np.tasks[k].id]));
    np.baselines = (p.baselines || []).map((b) => {
      const tt = {};
      Object.entries(b.tasks || {}).forEach(([k, v]) => tMap[k] && (tt[tMap[k]] = v));
      return Object.assign({}, b, { id: genId("b"), tasks: tt });
    });
    np.activeBaseline = null;
    const cols = {};
    Object.entries(p.columns || {}).forEach(([k, v]) => {
      if (k.startsWith("f:")) fMap[k.slice(2)] && (cols["f:" + fMap[k.slice(2)]] = v);
      else cols[k] = v;
    });
    np.columns = cols;
    if (names.has(np.name)) np.name += " (imported)";
    pMap[p.id] = np.id;
    STATE.projects[np.id] = normalizeProject(np);
    added++;
  });
  src.folders.forEach((f) => {
    let mine = STATE.folders.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
    const ids = f.projectIds.map((x) => pMap[x]).filter(Boolean);
    if (mine) mine.projectIds = [...new Set([...mine.projectIds, ...ids])];
    else STATE.folders.push({ id: genId("fd"), name: f.name, projectIds: ids });
  });
  src.templates.forEach((tp) => {
    if (STATE.templates.some((x) => x.name === tp.name)) return;
    const c = Object.assign({}, tp, { id: genId("tpl"), tasks: remapTasks(tp.tasks) });
    STATE.templates.push(c);
  });
  Object.values(STATE.projects).forEach(refreshStructure);
  return added;
}

/* ---------- Spreadsheet export ---------- */
const EXPORT_COLS = [
  ["num", "#"],
  ["level", "Level"],
  ["type", "Type"],
  ["name", "Name"],
  ["assignees", "Assignees"],
  ["start", "Start"],
  ["end", "Due"],
  ["dur", "Working days"],
  ["pct", "% complete"],
  ["hours", "Est. hours"],
  ["cost", "Est. cost"],
  ["fixed", "Fixed cost"],
  ["pred", "Predecessors"],
  ["priority", "Priority"],
  ["risk", "Risk"],
  ["tags", "Tags"],
  ["baseline", "Baseline start / due"],
];
function rowValues(p, t, keys) {
  const base = p.activeBaseline ? p.baselines.find((b) => b.id === p.activeBaseline) : null;
  const n = p.tasks.indexOf(t) + 1;
  const v = {
    num: n,
    level: t.level,
    type:
      t.level === 0 ? "Section" : t.milestone ? "Milestone" : t.summary ? "Parent task" : "Task",
    name: t.name,
    assignees: t.assignees.map(memberName).join("; "),
    start: t.start || "",
    end: t.end || "",
    dur: t.start ? durationOf(p, t) : "",
    pct: t.progress || 0,
    hours: t.summary ? t._hours || "" : (t.hours ?? ""),
    cost: t._cost ? Math.round(t._cost * 100) / 100 : "",
    fixed: t.fixedCost ?? "",
    pred: t.summary ? "" : predText(t, p),
    priority: t.priority ?? "",
    risk: t.risk ?? "",
    tags: t.tags.join("; "),
    baseline: base && base.tasks[t.id] ? base.tasks[t.id].join(" / ") : "",
  };
  const out = keys.map((k) => (k.startsWith("f:") ? (t.custom[k.slice(2)] ?? "") : v[k]));
  return out.map((x) => (typeof x === "boolean" ? (x ? "Yes" : "No") : x));
}
function openSpreadsheetDialog(kind) {
  const p = proj();
  const allCols = [...EXPORT_COLS, ...STATE.fields.map((f) => ["f:" + f.id, f.name])];
  const def = new Set([
    "num",
    "level",
    "type",
    "name",
    "assignees",
    "start",
    "end",
    "dur",
    "pct",
    "hours",
    "cost",
    "pred",
  ]);
  openDialog(
    `Export ${p.name} as ${kind === "xlsx" ? "Excel" : "CSV"}`,
    `<div class="d-field"><label>Columns</label><div class="checks cols">${allCols.map(([k, l]) => `<label class="d-check"><input type="checkbox" data-xc="${k}" ${def.has(k) || k.startsWith("f:") ? "checked" : ""}> ${escapeHtml(l)}</label>`).join("")}</div></div>
    ${kind === "xlsx" ? `<label class="d-check"><input type="checkbox" id="xWl" checked> Add a Workload sheet (hours per person per week)</label>` : ""}
    <div class="dlg-actions"><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="xGo">Download</button></div>`,
    (d) => {
      d.querySelector("#xGo").onclick = () => {
        const keys = [...d.querySelectorAll("[data-xc]:checked")].map((c) => c.dataset.xc);
        const head = keys.map((k) => (allCols.find((c) => c[0] === k) || [k, k])[1]);
        recompute(p);
        const rows = [head, ...p.tasks.map((t) => rowValues(p, t, keys))];
        const fname = p.name.replace(/[^\w\- ]+/g, "").trim() || "schedule";
        if (kind === "csv") {
          const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
          downloadBlob(new Blob(["﻿" + csv], { type: "text/csv" }), `${fname}-${stamp()}.csv`);
        } else {
          const sheets = [{ name: "Gantt", rows }];
          if (d.querySelector("#xWl").checked)
            sheets.push({ name: "Workload", rows: workloadRows(p) });
          downloadBlob(xlsxBlob(sheets), `${fname}-${stamp()}.xlsx`);
        }
        closeDialog();
      };
    },
    { wide: true, noFocus: true },
  );
}
function workloadRows(p) {
  const load = workload([p]);
  const span = projSpan(p);
  if (span.s === null) return [["No dated tasks"]];
  const wd = (new Date(span.s).getUTCDay() + 6) % 7;
  const weeks = [];
  for (let w = addDays(span.s, -wd); w <= span.e; w = addDays(w, 7)) weeks.push(w);
  const rows = [
    [
      "Person / resource",
      "Type",
      "Capacity h/day",
      ...weeks.map((w) => "W" + isoWeek(w) + " " + fmtISO(w)),
      "Total",
    ],
  ];
  STATE.members.forEach((m) => {
    const mm = load.get(m.id);
    if (!mm) return;
    let tot = 0;
    const vals = weeks.map((w) => {
      let h = 0;
      for (let d = w; d < addDays(w, 7); d = addDays(d, 1)) h += mm.get(d) || 0;
      tot += h;
      return Math.round(h * 10) / 10;
    });
    rows.push([m.name, MEMBER_KINDS[m.kind], m.capacity ?? 8, ...vals, Math.round(tot * 10) / 10]);
  });
  return rows;
}
const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/* minimal .xlsx writer: a zip (stored, no compression) of a few XML files */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipBlob(files, type) {
  const enc = new TextEncoder();
  const parts = [],
    central = [];
  let offset = 0;
  files.forEach(({ name, data }) => {
    const nameB = enc.encode(name);
    const dataB = typeof data === "string" ? enc.encode(data) : data;
    const crc = crc32(dataB);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(8, 0, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, dataB.length, true);
    h.setUint32(22, dataB.length, true);
    h.setUint16(26, nameB.length, true);
    parts.push(new Uint8Array(h.buffer), nameB, dataB);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, dataB.length, true);
    c.setUint32(24, dataB.length, true);
    c.setUint16(28, nameB.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), nameB);
    offset += 30 + nameB.length + dataB.length;
  });
  const cSize = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, cSize, true);
  e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type });
}
const xmlEsc = (s) =>
  String(s)
    .replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c])
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
function colName(i) {
  let s = "";
  i++;
  while (i) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}
function sheetXml(rows) {
  const body = rows
    .map(
      (r, ri) =>
        `<row r="${ri + 1}">${r
          .map((v, ci) => {
            const ref = colName(ci) + (ri + 1);
            if (typeof v === "number" && isFinite(v))
              return `<c r="${ref}"${ri === 0 ? ' s="1"' : ""}><v>${v}</v></c>`;
            if (v === "" || v === null || v === undefined) return "";
            return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
          })
          .join("")}</row>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${body}</sheetData></worksheet>`;
}
function xlsxBlob(sheets) {
  const files = [
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: "xl/styles.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) })),
  ];
  return zipBlob(files, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

/* ---------- CSV import ---------- */
const CSV_HEAD = [
  "Type",
  "Name",
  "Level",
  "Start",
  "Due",
  "Progress",
  "Assignees",
  "Hours",
  "Fixed cost",
  "Predecessors",
  "Milestone",
  "Tags",
  "Priority",
  "Risk",
];
function csvTemplate() {
  const d0 = nextWork({ workdays: [1, 2, 3, 4, 5], holidays: [] }, todayUTC);
  const iso = (n) => fmtISO(addDays(d0, n));
  const rows = [
    CSV_HEAD,
    ["Section", "Planning", "", "", "", "", "", "", "", "", "", "", "", ""],
    ["Task", "Kick-off meeting", 1, iso(0), iso(0), 100, "Alex", 2, "", "", "", "meeting", 3, ""],
    ["Task", "Write brief", 1, iso(1), iso(4), 40, "Alex; Designer", 12, 200, "2", "", "", 4, 2],
    ["Task", "Review brief", 2, iso(5), iso(6), 0, "Sam", 3, "", "3", "", "", "", ""],
    ["Task", "Brief approved", 1, iso(7), iso(7), 0, "", "", "", "4", "yes", "", "", ""],
  ];
  downloadBlob(
    new Blob(["﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" }),
    "schedule-import-template.csv",
  );
}
function parseCSV(text) {
  const rows = [];
  let row = [],
    cell = "",
    q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}
/** Accepts 2026-12-15, 15/12/2026 or 12/15/2026 (when the first part > 12 it's the day). */
function parseLooseDate(s) {
  s = String(s || "").trim();
  if (!s) return null;
  if (isISODate(s)) return s;
  const m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) {
    let [a, b, y] = [+m[1], +m[2], +m[3]];
    if (y < 100) y += 2000;
    const [d, mo] = a > 12 ? [a, b] : b > 12 ? [b, a] : [a, b];
    return fmtISO(Date.UTC(y, mo - 1, d));
  }
  const t = Date.parse(s);
  return isNaN(t)
    ? null
    : fmtISO(Date.UTC(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate()));
}
function openCsvImportDialog() {
  openDialog(
    "Import tasks from CSV",
    `<p class="empty-note">Columns: ${CSV_HEAD.join(", ")}. Only Name is required. Type is Section or Task, Level 1–4 nests subtasks, Assignees and Tags are separated by “;”, Predecessors are row numbers in the file (data rows, starting at 1), e.g. “2, 3SS+1”. Works with files saved from Excel, Google Sheets or Numbers.</p>
    <div class="d-field"><label>Put the tasks in</label>
      <label class="d-check"><input type="radio" name="ciTo" value="new" checked> A new project</label>
      <label class="d-check"><input type="radio" name="ciTo" value="cur"> The end of “${escapeHtml(proj().name)}”</label></div>
    <div class="dlg-actions"><button class="tool" id="ciTpl">Download template</button><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="ciPick">Choose CSV file…</button></div>`,
    (d) => {
      d.querySelector("#ciTpl").onclick = csvTemplate;
      d.querySelector("#ciPick").onclick = () => {
        csvTarget = d.querySelector('[name="ciTo"]:checked').value;
        document.getElementById("csvFile").click();
      };
    },
    { noFocus: true },
  );
}
let csvTarget = "new";
document.getElementById("csvFile").onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    e.target.value = "";
    try {
      const n = importCSV(parseCSV(r.result), f.name.replace(/\.csv$/i, ""));
      closeDialog();
      fillProjects();
      setView("sheet");
      toast(`Imported ${n} row${n === 1 ? "" : "s"} — undo is available.`);
    } catch (err) {
      console.error(err);
      alert("Could not read that CSV: " + err.message);
    }
  };
  r.readAsText(f);
};
function importCSV(rows, name) {
  if (!rows.length) throw new Error("the file is empty");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  // Accept our own export headings as well as the template's.
  const ALIAS = {
    progress: ["% complete", "%", "complete"],
    hours: ["est. hours", "estimated hours"],
    due: ["end", "finish", "end date", "due date"],
    start: ["start date"],
    assignees: ["assignee", "assigned to"],
    predecessors: ["pred", "depends on"],
  };
  const col = (n) => {
    const k = n.toLowerCase();
    return [k, ...(ALIAS[k] || [])].map((a) => head.indexOf(a)).find((i) => i >= 0) ?? -1;
  };
  const has = col("name") >= 0;
  const data = has ? rows.slice(1) : rows;
  const get = (r, n) =>
    has ? (col(n) >= 0 ? (r[col(n)] || "").trim() : "") : n === "Name" ? (r[0] || "").trim() : "";
  let p = proj();
  if (csvTarget === "new") {
    p = newProject(name || "Imported project");
    STATE.projects[p.id] = p;
    STATE.current = p.id;
  }
  const made = [];
  data.forEach((r) => {
    const nm = get(r, "Name");
    if (!nm) {
      made.push(null);
      return;
    }
    const type = get(r, "Type").toLowerCase();
    const isSec = type.startsWith("sec") || type === "phase" || get(r, "Level") === "0";
    const lvl = isSec ? 0 : clamp(parseInt(get(r, "Level")) || 1, 1, MAX_LEVEL);
    const t = T(nm, lvl, { summary: isSec });
    const s = parseLooseDate(get(r, "Start")),
      e = parseLooseDate(get(r, "Due"));
    if (!isSec && (s || e)) {
      t.start = s || e;
      t.end = e && parse(e) >= parse(t.start) ? e : t.start;
    }
    const pr = get(r, "Progress").replace("%", "");
    if (pr) t.progress = clamp(Math.round(+pr || 0), 0, 100);
    get(r, "Assignees")
      .split(/[;|]/)
      .map((x) => x.trim())
      .filter(Boolean)
      .forEach((n) => {
        const m = memberFor(n);
        if (m && !t.assignees.includes(m.id)) t.assignees.push(m.id);
      });
    const h = get(r, "Hours");
    if (h) t.hours = Math.max(0, +h || 0);
    const fc = get(r, "Fixed cost");
    if (fc) t.fixedCost = Math.max(0, +fc.replace(/[^\d.\-]/g, "") || 0);
    if (/^(y|yes|true|1|x)$/i.test(get(r, "Milestone")) || type === "milestone") {
      t.milestone = true;
      if (t.start) t.end = t.start;
    }
    t.tags = get(r, "Tags")
      .split(/[;|]/)
      .map((x) => x.trim())
      .filter(Boolean);
    const pri = parseInt(get(r, "Priority")),
      rk = parseInt(get(r, "Risk"));
    if (pri) t.priority = clamp(pri, 1, 5);
    if (rk) t.risk = clamp(rk, 1, 5);
    t._pred = get(r, "Predecessors");
    made.push(t);
  });
  const list = made.filter(Boolean);
  if (list.length && list[0].level > 0 && !p.tasks.length)
    list.unshift(T("Imported", 0, { summary: true }));
  p.tasks.push(...list);
  refreshStructure(p);
  made.forEach((t) => {
    if (!t || !t._pred || t.summary) return;
    t._pred
      .split(/[,\s]+/)
      .filter(Boolean)
      .forEach((tok) => {
        const m = tok.match(/^(\d+)(FS|SS)?([+-]\d+)?d?$/i);
        const pr = m && made[+m[1] - 1];
        if (pr && !pr.summary) addLink(t, pr.id, (m[2] || "FS").toUpperCase(), m[3] ? +m[3] : 0);
      });
    delete t._pred;
  });
  return list.length;
}

/* ---------- Image (PNG) and Print / PDF ---------- */
function openImageDialog(kind) {
  const p = proj();
  recompute(p);
  const sp = projSpan(p);
  const s = STATE.settings;
  openDialog(
    kind === "png" ? "Export image" : "Print / PDF",
    `${fieldRow("Title", `<input type="text" id="imTitle" value="${escapeHtml(p.name)}">`)}
    <div class="d-row">${fieldRow("From", `<input type="date" id="imFrom" value="${sp.s !== null ? fmtISO(sp.s) : ""}">`)}${fieldRow("To", `<input type="date" id="imTo" value="${sp.e !== null ? fmtISO(sp.e) : ""}">`)}</div>
    <div class="checks"><label class="d-check"><input type="checkbox" id="imList" checked> Task list</label>
    <label class="d-check"><input type="checkbox" id="imCols" checked> Columns shown in the sheet</label>
    <label class="d-check"><input type="checkbox" id="imHol" checked> Holidays & highlighted days</label>
    <label class="d-check"><input type="checkbox" id="imBase" ${p.activeBaseline ? "checked" : ""} ${p.baselines.length ? "" : "disabled"}> Baseline</label>
    <label class="d-check"><input type="checkbox" id="imSel" ${selected.size > 1 ? "" : "disabled"}> Only selected tasks (${selected.size})</label></div>
    ${kind === "pdf" ? `<div class="d-row">${fieldRow("Page", `<select id="imPage"><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select>`)}${fieldRow("Size", `<select id="imSize"><option>A4</option><option>A3</option><option>Letter</option><option>A1</option></select>`)}</div>` : ""}
    ${fieldRow("Logo", `<div class="d-row"><span id="imLogoPrev">${s.logo ? `<img src="${s.logo}" class="logo-prev">` : '<span class="empty-note">none</span>'}</span><button class="tool sm" id="imLogo">Choose…</button>${s.logo ? '<button class="tool sm" id="imLogoX">Remove</button>' : ""}</div>`)}
    <div class="dlg-actions"><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="imGo">${kind === "png" ? "Download PNG" : "Print / Save as PDF"}</button></div>`,
    (d) => {
      d.querySelector("#imLogo").onclick = () => document.getElementById("logoFile").click();
      const lx = d.querySelector("#imLogoX");
      if (lx)
        lx.onclick = () => {
          s.logo = null;
          save();
          closeDialog();
          openImageDialog(kind);
        };
      document.getElementById("logoFile").onchange = (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          s.logo = r.result;
          save();
          e.target.value = "";
          closeDialog();
          openImageDialog(kind);
        };
        r.readAsDataURL(f);
      };
      d.querySelector("#imGo").onclick = () => {
        const o = {
          title: d.querySelector("#imTitle").value,
          from: d.querySelector("#imFrom").value,
          to: d.querySelector("#imTo").value,
          list: d.querySelector("#imList").checked,
          cols: d.querySelector("#imCols").checked,
          hol: d.querySelector("#imHol").checked,
          base: d.querySelector("#imBase").checked,
          onlySel: d.querySelector("#imSel").checked,
          page: kind === "pdf" ? d.querySelector("#imPage").value : "",
          size: kind === "pdf" ? d.querySelector("#imSize").value : "",
        };
        closeDialog();
        if (kind === "png") exportPNG(o);
        else printPDF(o);
      };
    },
    { noFocus: true },
  );
}
function chartCanvas(o, scale = 2) {
  const p = proj();
  recompute(p);
  let rows = displayRows(p).filter((r) => r.kind === "task");
  if (o.onlySel) rows = rows.filter((r) => selected.has(r.t.id));
  const s0 = o.from ? parse(o.from) : lastRange.start,
    e0 = o.to ? parse(o.to) : lastRange.end;
  const start = addDays(s0, -2),
    end = addDays(e0, 3);
  const dw = clamp(1100 / days(start, end), 3, 30);
  const cols = o.cols ? visibleCols(p).filter((c) => c.key !== "assignee" || true) : [];
  const nameWpx = o.list ? 240 : 0;
  const colW = o.list ? cols.reduce((a, c) => a + Math.max(c.w, 44), 0) : 0;
  const LW = o.list ? 30 + nameWpx + colW : 0;
  const rh = 24,
    headH = 70,
    topH = 44;
  const W = LW + days(start, end) * dw + 20,
    H = topH + headH + rows.length * rh + 20;
  const cv = document.createElement("canvas");
  cv.width = W * scale;
  cv.height = H * scale;
  const g = cv.getContext("2d");
  g.scale(scale, scale);
  const dark = STATE.settings.dark;
  const C = {
    bg: dark ? "#1d201f" : "#ffffff",
    ink: dark ? "#e8e9e6" : "#2a2e2c",
    soft: dark ? "#a2a7a3" : "#7c817d",
    line: dark ? "#3a3f3c" : "#d8dad4",
    wk: dark ? "#262a28" : "#f0f1ec",
    red: "#b23a2e",
    sum: dark ? "#cfd2cd" : "#3a3f3b",
  };
  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = C.ink;
  g.font = "600 16px -apple-system, Segoe UI, Arial, sans-serif";
  g.fillText(o.title || p.name, 12, 26);
  g.font = "11px -apple-system, Segoe UI, Arial, sans-serif";
  g.fillStyle = C.soft;
  g.fillText(`${fmtLong(s0)} – ${fmtLong(e0)} · exported ${fmtLong(todayUTC)}`, 12, 40);
  const x0 = LW,
    xOf = (t) => x0 + ((t - start) / DAY) * dw;
  const y0 = topH + headH;
  const c = cal(p);
  for (let t = start; t <= end; t = addDays(t, 1)) {
    const h = c.hi.get(t);
    let fill = null;
    if (o.hol && h)
      fill = h.kind === "holiday" ? (dark ? "#3a2a28" : "#f3dcd8") : h.color || "#F2D57E";
    else if (!isWork(p, t)) fill = C.wk;
    if (fill) {
      g.fillStyle = fill;
      g.globalAlpha = o.hol && h && h.kind !== "holiday" ? 0.45 : 1;
      g.fillRect(xOf(t), topH + 46, dw, H - topH - 46);
      g.globalAlpha = 1;
    }
  }
  // header
  g.strokeStyle = C.line;
  g.fillStyle = C.ink;
  g.font = "10px ui-monospace, Menlo, monospace";
  let cur = start;
  while (cur <= end) {
    const d = new Date(cur);
    const ms = Math.max(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), start);
    g.fillText(
      MON[d.getUTCMonth()].toUpperCase() + " " + d.getUTCFullYear(),
      xOf(ms) + 4,
      topH + 14,
    );
    g.beginPath();
    g.moveTo(xOf(ms) + 0.5, topH);
    g.lineTo(xOf(ms) + 0.5, H);
    g.stroke();
    cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  g.fillStyle = C.soft;
  const wd = (new Date(start).getUTCDay() + 6) % 7;
  for (let t = addDays(start, -wd); t <= end; t = addDays(t, 7)) {
    if (t < start) continue;
    g.fillText(
      STATE.settings.weekLabel === "number" ? "W" + isoWeek(t) : fmtShort(t),
      xOf(t) + 3,
      topH + 30,
    );
    g.strokeStyle = C.line;
    g.beginPath();
    g.moveTo(xOf(t) + 0.5, topH + 20);
    g.lineTo(xOf(t) + 0.5, H);
    g.stroke();
  }
  if (dw >= 12)
    for (let t = start; t <= end; t = addDays(t, 1))
      g.fillText(String(new Date(t).getUTCDate()), xOf(t) + 2, topH + 44);
  g.strokeStyle = C.line;
  g.beginPath();
  g.moveTo(0, y0 - 0.5);
  g.lineTo(W, y0 - 0.5);
  g.stroke();
  // task list header
  if (o.list) {
    g.fillStyle = C.soft;
    g.font = "10px ui-monospace, Menlo, monospace";
    g.fillText("#", 6, y0 - 8);
    g.fillText("ACTIVITY", 34, y0 - 8);
    let cx = 30 + nameWpx;
    cols.forEach((cc) => {
      g.fillText(cc.label.toUpperCase().slice(0, 8), cx + 2, y0 - 8);
      cx += Math.max(cc.w, 44);
    });
  }
  const base =
    o.base && p.activeBaseline
      ? p.baselines.find((b) => b.id === p.activeBaseline)
      : o.base
        ? p.baselines[p.baselines.length - 1]
        : null;
  rows.forEach(({ t, i }, k) => {
    const y = y0 + k * rh;
    g.strokeStyle = C.line;
    g.beginPath();
    g.moveTo(0, y + rh - 0.5);
    g.lineTo(W, y + rh - 0.5);
    g.stroke();
    if (o.list) {
      g.fillStyle = C.soft;
      g.font = "10px ui-monospace, Menlo, monospace";
      g.fillText(String(i + 1), 6, y + 16);
      g.fillStyle = C.ink;
      g.font =
        (t.level === 0 ? "600 " : t.summary ? "600 " : "") +
        "12px -apple-system, Segoe UI, Arial, sans-serif";
      const nm = (t.milestone ? "◆ " : "") + (t.level === 0 ? t.name.toUpperCase() : t.name);
      g.save();
      g.beginPath();
      g.rect(30, y, nameWpx - 4, rh);
      g.clip();
      g.fillText(nm, 34 + Math.max(0, t.level - 1) * 14, y + 16);
      g.restore();
      let cx = 30 + nameWpx;
      g.font = "10px ui-monospace, Menlo, monospace";
      g.fillStyle = C.soft;
      cols.forEach((cc) => {
        const tmp = document.createElement("div");
        tmp.innerHTML = cellHtml(cc, t, p);
        let txt = tmp.textContent.trim();
        if (cc.key === "assignee") txt = t.assignees.map(memberName).join(", ");
        g.save();
        g.beginPath();
        g.rect(cx, y, Math.max(cc.w, 44) - 2, rh);
        g.clip();
        g.fillText(txt, cx + 2, y + 16);
        g.restore();
        cx += Math.max(cc.w, 44);
      });
    }
    if (base && base.tasks[t.id] && !t.summary) {
      const [bs, be] = base.tasks[t.id];
      g.fillStyle = dark ? "#5a5f5c" : "#c3c6bf";
      g.fillRect(xOf(parse(bs)), y + 18, Math.max(2, days(parse(bs), parse(be)) * dw - 2), 3);
    }
    if (!t.start) return;
    const x = xOf(parse(t.start)),
      w = Math.max(2, days(parse(t.start), parse(t.end)) * dw - 2);
    const col = t.summary ? (t.level === 0 ? C.sum : t.color || C.sum) : barColor(p, t, i);
    if (t.summary) {
      g.fillStyle = col;
      g.fillRect(x, y + 9, w, t.level === 0 ? 6 : 4);
    } else if (t.milestone) {
      g.fillStyle = col;
      g.save();
      g.translate(x + dw / 2, y + rh / 2);
      g.rotate(Math.PI / 4);
      g.fillRect(-5, -5, 10, 10);
      g.restore();
    } else {
      g.fillStyle = col;
      g.fillRect(x, y + 5, w, 13);
      g.fillStyle = shade(col, -45);
      g.fillRect(x, y + 5, (w * (t.progress || 0)) / 100, 13);
    }
    g.fillStyle = C.soft;
    g.font = "11px -apple-system, Segoe UI, Arial, sans-serif";
    g.fillText(t.name, x + w + 6 + (t.milestone ? 6 : 0), y + 16);
  });
  if (STATE.settings.showToday && todayUTC >= start && todayUTC <= end) {
    g.strokeStyle = C.red;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(xOf(todayUTC), topH + 46);
    g.lineTo(xOf(todayUTC), H);
    g.stroke();
  }
  return { cv, W, H };
}
function drawLogoThen(cv, W, cb) {
  const logo = STATE.settings.logo;
  if (!logo) return cb();
  const img = new Image();
  img.onload = () => {
    const g = cv.getContext("2d");
    const h = 30,
      w = (img.width / img.height) * h;
    g.drawImage(img, W - w - 12, 8, w, h);
    cb();
  };
  img.onerror = cb;
  img.src = logo;
}
function exportPNG(o) {
  const { cv, W } = chartCanvas(o, 2);
  drawLogoThen(cv, W, () =>
    cv.toBlob(
      (b) =>
        downloadBlob(
          b,
          (o.title || "schedule").replace(/[^\w\- ]+/g, "").trim() + "-" + stamp() + ".png",
        ),
      "image/png",
    ),
  );
}
function printPDF(o) {
  const { cv, W } = chartCanvas(o, 2);
  drawLogoThen(cv, W, () => {
    const ph = document.getElementById("printhead");
    ph.innerHTML = `<img src="${cv.toDataURL("image/png")}" alt="">`;
    let st = document.getElementById("pageStyle");
    if (!st) {
      st = document.createElement("style");
      st.id = "pageStyle";
      document.head.appendChild(st);
    }
    st.textContent = `@page{size:${o.size || "A4"} ${o.page || "landscape"};margin:10mm;}`;
    document.body.classList.add("printing");
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.body.classList.remove("printing");
        ph.innerHTML = "";
      }, 500);
    }, 100);
  });
}
