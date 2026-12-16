/* =====================================================================
   dialogs.js — toolbar menus and the settings dialogs: working days,
   people & resources, custom fields, bar colors, folders, filters,
   saved views, baselines, columns, projects and templates.
   ===================================================================== */

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/* ---------- Options menu ---------- */
function optionsMenu(anchor) {
  const s = STATE.settings;
  openMenu(anchor, [
    { label: "Working days & holidays…", action: openWorkdaysDialog },
    { label: "People & resources…", hint: "rates, capacity, time off", action: openPeopleDialog },
    { label: "Custom fields…", action: openFieldsDialog },
    { label: "Bar colors…", action: openColorsDialog },
    { sep: true },
    {
      label: "Keep gaps when dragging",
      hint: "move linked tasks along",
      checked: s.keepLag,
      action: () => {
        s.keepLag = !s.keepLag;
        render();
      },
    },
    {
      label: "Show today line",
      checked: s.showToday,
      action: () => {
        s.showToday = !s.showToday;
        render();
      },
    },
    {
      label: "Week labels: " + (s.weekLabel === "number" ? "week numbers" : "dates"),
      hint: "switch",
      action: () => {
        s.weekLabel = s.weekLabel === "number" ? "date" : "number";
        render();
      },
    },
    {
      label: "Dark mode",
      checked: s.dark,
      action: () => {
        s.dark = !s.dark;
        applyTheme();
        render();
      },
    },
    { sep: true },
    {
      label: "Auto-schedule from a date…",
      action: openAutoScheduleDialog,
      disabled: viewMode === "over" || viewMode === "team",
    },
  ]);
}

/* ---------- Working days & holidays ---------- */
function openWorkdaysDialog() {
  const p = proj();
  const draw = (d) => {
    d.querySelector("#wdDays").innerHTML = [1, 2, 3, 4, 5, 6, 0]
      .map(
        (k) =>
          `<label class="d-check"><input type="checkbox" data-wd="${k}" ${p.workdays.includes(k) ? "checked" : ""}> ${DOW[k]}</label>`,
      )
      .join("");
    d.querySelector("#wdList").innerHTML = p.holidays.length
      ? p.holidays
          .slice()
          .sort((a, b) => (a.start < b.start ? -1 : 1))
          .map(
            (
              h,
            ) => `<div class="hrow" data-h="${h.id}"><select data-hk><option value="holiday" ${h.kind === "holiday" ? "selected" : ""}>Holiday</option><option value="highlight" ${h.kind !== "holiday" ? "selected" : ""}>Highlight</option></select>
          <input type="date" data-hs value="${h.start}"><span>to</span><input type="date" data-he value="${h.end || h.start}"><input type="text" data-hn value="${escapeHtml(h.name || "")}" placeholder="Name"><input type="color" data-hc value="${h.color || "#F2D57E"}" ${h.kind === "holiday" ? "disabled" : ""} title="Highlight color"><b data-hdel title="Remove">×</b></div>`,
          )
          .join("")
      : '<p class="empty-note">No holidays yet. You can also right-click (or long-press) a date in the timeline header.</p>';
    d.querySelectorAll("[data-wd]").forEach(
      (c) =>
        (c.onchange = () => {
          const k = +c.dataset.wd;
          p.workdays = c.checked
            ? [...new Set([...p.workdays, k])]
            : p.workdays.filter((x) => x !== k);
          render();
        }),
    );
    d.querySelectorAll("[data-h]").forEach((row) => {
      const h = p.holidays.find((x) => x.id === row.dataset.h);
      const upd = () => {
        h.kind = row.querySelector("[data-hk]").value;
        h.start = row.querySelector("[data-hs]").value || h.start;
        h.end = row.querySelector("[data-he]").value || h.start;
        if (parse(h.end) < parse(h.start)) h.end = h.start;
        h.name = row.querySelector("[data-hn]").value;
        h.color = row.querySelector("[data-hc]").value;
        render();
        draw(d);
      };
      row.querySelectorAll("select,input").forEach((el) => (el.onchange = upd));
      row.querySelector("[data-hdel]").onclick = () => {
        p.holidays = p.holidays.filter((x) => x !== h);
        render();
        draw(d);
      };
    });
  };
  openDialog(
    "Working days & holidays · " + p.name,
    `<p class="empty-note">Task lengths (Dur) count working days only, and linked tasks skip non-working days.</p>
    <div class="d-field"><label>Working days</label><div class="wd" id="wdDays"></div></div>
    <div class="d-field"><label>Holidays and highlighted days</label><div id="wdList"></div></div>
    <div class="dlg-actions"><button class="tool" id="wdAddH">+ Holiday</button><button class="tool" id="wdAddL">+ Highlight</button><span class="spacer"></span><button class="tool" data-close>Done</button></div>`,
    (d) => {
      draw(d);
      const add = (kind) => {
        const iso = fmtISO(todayUTC);
        p.holidays.push({
          id: genId("h"),
          start: iso,
          end: iso,
          kind,
          name: kind === "holiday" ? "Holiday" : "",
          color: "#F2D57E",
        });
        render();
        draw(d);
      };
      d.querySelector("#wdAddH").onclick = () => add("holiday");
      d.querySelector("#wdAddL").onclick = () => add("highlight");
    },
    { wide: true, noFocus: true },
  );
}

/* ---------- People & resources ---------- */
function openPeopleDialog() {
  const cur = STATE.settings.currency || "";
  const draw = (d) => {
    const used = new Map();
    Object.values(STATE.projects).forEach((p) =>
      p.tasks.forEach((t) => t.assignees.forEach((m) => used.set(m, (used.get(m) || 0) + 1))),
    );
    d.querySelector("#ppList").innerHTML = STATE.members.length
      ? `<div class="pp-head"><span>Name</span><span>Type</span><span>Rate / h</span><span>Hours / day</span><span>Tasks</span><span></span></div>` +
        STATE.members
          .map(
            (
              m,
            ) => `<div class="pp-row" data-m="${m.id}"><span class="pp-name"><label class="pp-color" title="Change color">${memberChip(m.id, true)}<input type="color" data-mcol value="${memberColor(m)}"></label>${m.color ? '<button class="pp-reset" data-mcolreset title="Back to the default color">↺</button>' : ""}<input type="text" data-mn value="${escapeHtml(m.name)}"></span>
          <select data-mk>${Object.entries(MEMBER_KINDS)
            .map(([k, v]) => `<option value="${k}" ${m.kind === k ? "selected" : ""}>${v}</option>`)
            .join("")}</select>
          <input type="number" data-mr min="0" step="any" value="${m.rate || 0}"><input type="number" data-mc min="0" step="0.5" value="${m.capacity ?? 8}">
          <span class="pp-n">${used.get(m.id) || 0}</span><span class="pp-btns"><button class="tool sm" data-mto>Time off (${(m.timeOff || []).length})</button><b data-mdel title="Remove">×</b></span>
          <div class="pp-to" hidden>${(m.timeOff || [])
            .map(
              (o, k) =>
                `<div class="hrow" data-to="${k}"><input type="date" data-ts value="${o.start}"><span>to</span><input type="date" data-te value="${o.end || o.start}"><input type="text" data-tn value="${escapeHtml(o.note || "")}" placeholder="Vacation, sick leave…"><b data-tdel>×</b></div>`,
            )
            .join("")}<button class="tool sm" data-toadd>+ Add time off</button></div></div>`,
          )
          .join("")
      : '<p class="empty-note">No people or resources yet. Add one here, or type a name when assigning a task.</p>';
    d.querySelectorAll("[data-m]").forEach((row) => {
      const m = memberById(row.dataset.m);
      row.querySelector("[data-mn]").onchange = (e) => {
        const v = e.target.value.trim();
        if (v) m.name = v;
        render();
      };
      row.querySelector("[data-mcol]").onchange = (e) => {
        m.color = e.target.value;
        render();
        draw(d);
      };
      const reset = row.querySelector("[data-mcolreset]");
      if (reset)
        reset.onclick = () => {
          delete m.color;
          render();
          draw(d);
        };
      row.querySelector("[data-mk]").onchange = (e) => {
        m.kind = e.target.value;
        render();
      };
      row.querySelector("[data-mr]").onchange = (e) => {
        m.rate = Math.max(0, +e.target.value || 0);
        render();
      };
      row.querySelector("[data-mc]").onchange = (e) => {
        m.capacity = Math.max(0, +e.target.value || 0);
        render();
      };
      const toBox = row.querySelector(".pp-to");
      row.querySelector("[data-mto]").onclick = () => (toBox.hidden = !toBox.hidden);
      row.querySelector("[data-toadd]").onclick = () => {
        m.timeOff = m.timeOff || [];
        const iso = fmtISO(todayUTC);
        m.timeOff.push({ start: iso, end: iso, note: "" });
        render();
        draw(d);
        d.querySelector(`[data-m="${m.id}"] .pp-to`).hidden = false;
      };
      row.querySelectorAll("[data-to]").forEach((tr) => {
        const o = m.timeOff[+tr.dataset.to];
        tr.querySelectorAll("input").forEach(
          (el) =>
            (el.onchange = () => {
              o.start = tr.querySelector("[data-ts]").value || o.start;
              o.end = tr.querySelector("[data-te]").value || o.start;
              if (parse(o.end) < parse(o.start)) o.end = o.start;
              o.note = tr.querySelector("[data-tn]").value;
              render();
            }),
        );
        tr.querySelector("[data-tdel]").onclick = () => {
          m.timeOff.splice(+tr.dataset.to, 1);
          render();
          draw(d);
          d.querySelector(`[data-m="${m.id}"] .pp-to`).hidden = false;
        };
      });
      row.querySelector("[data-mdel]").onclick = () => {
        const n = used.get(m.id) || 0;
        if (
          n &&
          !confirm(
            `Remove ${m.name}? They'll be unassigned from ${n} task${n === 1 ? "" : "s"}. (You can undo this.)`,
          )
        )
          return;
        Object.values(STATE.projects).forEach((p) =>
          p.tasks.forEach((t) => (t.assignees = t.assignees.filter((x) => x !== m.id))),
        );
        STATE.members = STATE.members.filter((x) => x !== m);
        render();
        draw(d);
      };
    });
  };
  openDialog(
    "People & resources",
    `<p class="empty-note">People and resources (roles, teams, vendors, equipment) can all be assigned to tasks, several per task. Cost = estimated hours × rate, split between assignees, plus each task's fixed cost. Hours / day is the capacity used for workload warnings. Click an avatar to change its color.</p>
    <div id="ppList" class="pp"></div>
    <div class="dlg-actions"><input type="text" id="ppName" placeholder="New name"><select id="ppKind">${Object.entries(
      MEMBER_KINDS,
    )
      .map(([k, v]) => `<option value="${k}">${v}</option>`)
      .join("")}</select><button class="tool" id="ppAdd">+ Add</button>
    <span class="spacer"></span><label class="d-inline">Currency symbol <input type="text" id="ppCur" value="${escapeHtml(cur)}" maxlength="4" style="width:46px"></label><button class="tool" data-close>Done</button></div>`,
    (d) => {
      draw(d);
      const add = () => {
        const n = d.querySelector("#ppName").value.trim();
        if (!n) return;
        if (STATE.members.some((m) => m.name.toLowerCase() === n.toLowerCase()))
          return toast(n + " is already in the list.");
        STATE.members.push(newMember(n, d.querySelector("#ppKind").value));
        d.querySelector("#ppName").value = "";
        render();
        draw(d);
      };
      d.querySelector("#ppAdd").onclick = add;
      d.querySelector("#ppName").onkeydown = (e) => {
        if (e.key === "Enter") add();
      };
      d.querySelector("#ppCur").onchange = (e) => {
        STATE.settings.currency = e.target.value.trim();
        render();
      };
    },
    { wide: true },
  );
}

/* ---------- Custom fields ---------- */
function openFieldsDialog() {
  const p = proj();
  const draw = (d) => {
    d.querySelector("#cfList").innerHTML = STATE.fields.length
      ? STATE.fields
          .map(
            (
              f,
            ) => `<div class="cf-row" data-f="${f.id}"><input type="text" data-fn value="${escapeHtml(f.name)}">
        <select data-ft>${Object.entries(FIELD_TYPES)
          .map(([k, v]) => `<option value="${k}" ${f.type === k ? "selected" : ""}>${v}</option>`)
          .join("")}</select>
        <label class="d-check"><input type="checkbox" data-fv ${p.columns["f:" + f.id] ? "checked" : ""}> Column in this project</label><b data-fdel title="Delete field and all its values">×</b>
        ${f.type === "dropdown" ? `<input type="text" class="cf-opts" data-fo value="${escapeHtml((f.options || []).join(", "))}" placeholder="Options, comma separated">` : ""}</div>`,
          )
          .join("")
      : '<p class="empty-note">No custom fields yet.</p>';
    d.querySelectorAll("[data-f]").forEach((row) => {
      const f = STATE.fields.find((x) => x.id === row.dataset.f);
      row.querySelector("[data-fn]").onchange = (e) => {
        f.name = e.target.value.trim() || f.name;
        render();
      };
      row.querySelector("[data-ft]").onchange = (e) => {
        f.type = e.target.value;
        if (f.type === "dropdown" && !f.options) f.options = [];
        render();
        draw(d);
      };
      row.querySelector("[data-fv]").onchange = (e) => {
        p.columns["f:" + f.id] = e.target.checked;
        render();
      };
      const fo = row.querySelector("[data-fo]");
      if (fo)
        fo.onchange = () => {
          f.options = [
            ...new Set(
              fo.value
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          ];
          render();
        };
      row.querySelector("[data-fdel]").onclick = () => {
        if (!confirm(`Delete the field "${f.name}" and all its values? (You can undo this.)`))
          return;
        STATE.fields = STATE.fields.filter((x) => x !== f);
        Object.values(STATE.projects).forEach((pp) => {
          pp.tasks.forEach((t) => delete t.custom[f.id]);
          delete pp.columns["f:" + f.id];
        });
        render();
        draw(d);
      };
    });
  };
  openDialog(
    "Custom fields",
    `<p class="empty-note">Fields are shared by all projects. Tick “Column” to show one in this project's task list. Values are edited in the table or the task details.</p><div id="cfList"></div>
    <div class="dlg-actions"><input type="text" id="cfName" placeholder="New field name"><select id="cfType">${Object.entries(
      FIELD_TYPES,
    )
      .map(([k, v]) => `<option value="${k}">${v}</option>`)
      .join(
        "",
      )}</select><button class="tool" id="cfAdd">+ Add field</button><span class="spacer"></span><button class="tool" data-close>Done</button></div>`,
    (d) => {
      draw(d);
      const add = () => {
        const n = d.querySelector("#cfName").value.trim();
        if (!n) return;
        const f = { id: genId("f"), name: n, type: d.querySelector("#cfType").value, options: [] };
        STATE.fields.push(f);
        p.columns["f:" + f.id] = true;
        d.querySelector("#cfName").value = "";
        render();
        draw(d);
      };
      d.querySelector("#cfAdd").onclick = add;
      d.querySelector("#cfName").onkeydown = (e) => {
        if (e.key === "Enter") add();
      };
    },
    { wide: true },
  );
}

/* ---------- Bar colors ---------- */
function openColorsDialog() {
  const s = STATE.settings;
  openDialog(
    "Bar colors",
    `<div class="d-field"><label>Default bar color</label>
      <label class="d-check"><input type="radio" name="cm" value="phase" ${s.colorMode === "phase" ? "checked" : ""}> By section (minimal: each section has its own muted color)</label>
      <label class="d-check"><input type="radio" name="cm" value="status" ${s.colorMode === "status" ? "checked" : ""}> By status (scheduled / overdue / done)</label></div>
    <div class="d-row">${["scheduled", "overdue", "done"].map((k) => `<div class="d-field"><label>${k[0].toUpperCase() + k.slice(1)}</label><input type="color" data-sc="${k}" value="${s.statusColors[k]}"></div>`).join("")}</div>
    <div class="d-field"><label>Palette (15 colors for tasks and sections)</label><div class="palette">${s.palette.map((c, k) => `<input type="color" data-pal="${k}" value="${c}">`).join("")}</div></div>
    <p class="empty-note">A color picked on a task or section always wins over the default. Pick colors in the task details pane.</p>
    <div class="dlg-actions"><button class="tool" id="palReset">Reset palette & status colors</button><span class="spacer"></span><button class="tool" data-close>Done</button></div>`,
    (d) => {
      d.querySelectorAll('[name="cm"]').forEach(
        (r) => (r.onchange = () => ((s.colorMode = r.value), render())),
      );
      d.querySelectorAll("[data-sc]").forEach(
        (c) => (c.onchange = () => ((s.statusColors[c.dataset.sc] = c.value), render())),
      );
      d.querySelectorAll("[data-pal]").forEach(
        (c) =>
          (c.onchange = () => {
            const old = s.palette[+c.dataset.pal];
            s.palette[+c.dataset.pal] = c.value;
            // tasks using the old palette color follow the change
            Object.values(STATE.projects).forEach((p) =>
              p.tasks.forEach((t) => t.color === old && (t.color = c.value)),
            );
            render();
          }),
      );
      d.querySelector("#palReset").onclick = () => {
        s.palette = DEFAULT_PALETTE.slice();
        s.statusColors = DEFAULT_SETTINGS().statusColors;
        closeDialog();
        render();
        openColorsDialog();
      };
    },
    { noFocus: true },
  );
}

/* ---------- Folders ---------- */
function openFoldersDialog() {
  const draw = (d) => {
    d.querySelector("#fdList").innerHTML = STATE.folders.length
      ? STATE.folders
          .map(
            (
              f,
              k,
            ) => `<div class="fd" data-fd="${f.id}"><div class="fd-head"><input type="text" data-fdn value="${escapeHtml(f.name)}"><button class="iconbtn" data-fup ${k === 0 ? "disabled" : ""} title="Move up">↑</button><button class="iconbtn" data-fdown ${k === STATE.folders.length - 1 ? "disabled" : ""} title="Move down">↓</button><b data-fddel title="Delete folder (projects are kept)">×</b></div>
        <div class="fd-projs">${Object.values(STATE.projects)
          .map(
            (p) =>
              `<label class="d-check"><input type="checkbox" data-fp="${p.id}" ${f.projectIds.includes(p.id) ? "checked" : ""}> ${escapeHtml(p.name)}</label>`,
          )
          .join("")}</div></div>`,
          )
          .join("")
      : '<p class="empty-note">No folders yet. Folders group projects so All projects can show one group at a time.</p>';
    d.querySelectorAll("[data-fd]").forEach((row) => {
      const f = STATE.folders.find((x) => x.id === row.dataset.fd);
      const k = STATE.folders.indexOf(f);
      row.querySelector("[data-fdn]").onchange = (e) => (
        (f.name = e.target.value.trim() || f.name),
        render()
      );
      row.querySelector("[data-fup]").onclick = () => {
        STATE.folders.splice(k, 1);
        STATE.folders.splice(k - 1, 0, f);
        render();
        draw(d);
      };
      row.querySelector("[data-fdown]").onclick = () => {
        STATE.folders.splice(k, 1);
        STATE.folders.splice(k + 1, 0, f);
        render();
        draw(d);
      };
      row.querySelector("[data-fddel]").onclick = () => {
        STATE.folders = STATE.folders.filter((x) => x !== f);
        if (folderView === f.id) folderView = null;
        render();
        draw(d);
      };
      row.querySelectorAll("[data-fp]").forEach(
        (c) =>
          (c.onchange = () => {
            f.projectIds = c.checked
              ? [...new Set([...f.projectIds, c.dataset.fp])]
              : f.projectIds.filter((x) => x !== c.dataset.fp);
            render();
          }),
      );
    });
  };
  openDialog(
    "Project folders",
    `<div id="fdList"></div><div class="dlg-actions"><input type="text" id="fdName" placeholder="New folder name"><button class="tool" id="fdAdd">+ Add folder</button><span class="spacer"></span><button class="tool" data-close>Done</button></div>`,
    (d) => {
      draw(d);
      const add = () => {
        const n = d.querySelector("#fdName").value.trim();
        if (!n) return;
        STATE.folders.push({ id: genId("fd"), name: n, projectIds: [] });
        d.querySelector("#fdName").value = "";
        render();
        draw(d);
      };
      d.querySelector("#fdAdd").onclick = add;
      d.querySelector("#fdName").onkeydown = (e) => {
        if (e.key === "Enter") add();
      };
    },
    { wide: true },
  );
}

/* ---------- Filter ---------- */
function openFilterDialog() {
  const f = JSON.parse(JSON.stringify(filter));
  const tags = allTags();
  openDialog(
    "Filter tasks",
    `${fieldRow("Task name contains", `<input type="text" id="flText" value="${escapeHtml(f.text)}">`)}
    ${fieldRow("Assigned to", `<div class="checks">${STATE.members.map((m) => `<label class="d-check"><input type="checkbox" data-flm="${m.id}" ${f.members.includes(m.id) ? "checked" : ""}> ${escapeHtml(m.name)}</label>`).join("")}<label class="d-check"><input type="checkbox" data-flm="__none" ${f.members.includes("__none") ? "checked" : ""}> Unassigned</label></div>`)}
    ${tags.length ? fieldRow("Tags", `<div class="checks">${tags.map((g) => `<label class="d-check"><input type="checkbox" data-flt="${escapeHtml(g)}" ${f.tags.includes(g) ? "checked" : ""}> ${escapeHtml(g)}</label>`).join("")}</div>`) : ""}
    <div class="d-row">${fieldRow("Between", `<input type="date" id="flFrom" value="${f.from}">`)}${fieldRow("And", `<input type="date" id="flTo" value="${f.to}">`)}</div>
    <div class="d-row">${fieldRow("Status", `<select id="flStatus"><option value="">Any</option>${["open", "done", "overdue", "milestone"].map((s) => `<option ${f.status === s ? "selected" : ""}>${s}</option>`).join("")}</select>`)}${fieldRow("Priority at least", levelSelect("flPri", f.priority ? +f.priority : null))}</div>
    <div class="dlg-actions"><button class="tool" id="flClear">Clear</button><button class="tool" id="flSave">Save as view…</button><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="flApply">Apply</button></div>`,
    (d) => {
      const read = () => ({
        text: d.querySelector("#flText").value.trim(),
        members: [...d.querySelectorAll("[data-flm]:checked")].map((c) => c.dataset.flm),
        tags: [...d.querySelectorAll("[data-flt]:checked")].map((c) => c.dataset.flt),
        from: d.querySelector("#flFrom").value,
        to: d.querySelector("#flTo").value,
        status: d.querySelector("#flStatus").value,
        priority: d.querySelector("#flPri").value,
      });
      d.querySelector("#flApply").onclick = () => {
        filter = read();
        closeDialog();
        render();
      };
      d.querySelector("#flClear").onclick = () => {
        filter = emptyFilter();
        closeDialog();
        render();
      };
      d.querySelector("#flSave").onclick = () => {
        const fl = read();
        if (!filterActive(fl)) return toast("Set a filter first.");
        const name = prompt("Name this view:", "My view");
        if (!name) return;
        proj().segments.push({ id: genId("sg"), name: name.trim(), filter: fl });
        filter = fl;
        closeDialog();
        render();
      };
      d.querySelector("#flText").onkeydown = (e) => {
        if (e.key === "Enter") d.querySelector("#flApply").click();
      };
    },
  );
}
function segmentsMenu(anchor) {
  const p = proj();
  const items = p.segments.map((sg) => ({
    label: sg.name,
    checked: JSON.stringify(sg.filter) === JSON.stringify(filter),
    action: () => {
      filter =
        JSON.stringify(sg.filter) === JSON.stringify(filter)
          ? emptyFilter()
          : JSON.parse(JSON.stringify(sg.filter));
      render();
    },
  }));
  if (!items.length) items.push({ label: "No saved views yet", disabled: true });
  items.push(
    { sep: true },
    {
      label: "Save current filter as view…",
      disabled: !filterActive(),
      action: () => {
        const name = prompt("Name this view:", "My view");
        if (!name) return;
        p.segments.push({
          id: genId("sg"),
          name: name.trim(),
          filter: JSON.parse(JSON.stringify(filter)),
        });
        render();
      },
    },
  );
  if (p.segments.length)
    items.push(
      { heading: "Delete" },
      ...p.segments.map((sg) => ({
        label: "Delete “" + sg.name + "”",
        danger: true,
        action: () => {
          p.segments = p.segments.filter((x) => x !== sg);
          render();
        },
      })),
    );
  openMenu(anchor, items);
}

/* ---------- Columns ---------- */
function columnsMenu(anchor) {
  const p = proj();
  const items = COLS.map((c) => ({
    label: {
      assignee: "Assignee",
      hours: "Estimated hours",
      cost: "Estimated cost",
      start: "Start",
      dur: "Duration",
      end: "Due",
      pct: "% complete",
      pred: "Predecessors",
      priority: "Priority",
      risk: "Risk",
      tags: "Tags",
    }[c.key],
    checked: p.columns[c.key],
    keepOpen: true,
    action: () => {
      p.columns[c.key] = !p.columns[c.key];
      render();
      columnsMenu(anchor);
    },
  }));
  if (STATE.fields.length)
    items.push(
      { heading: "Custom fields" },
      ...STATE.fields.map((f) => ({
        label: f.name,
        checked: p.columns["f:" + f.id],
        keepOpen: true,
        action: () => {
          p.columns["f:" + f.id] = !p.columns["f:" + f.id];
          render();
          columnsMenu(anchor);
        },
      })),
    );
  items.push({ sep: true }, { label: "Manage custom fields…", action: openFieldsDialog });
  if (narrow())
    items.push({ label: "On phones, Start, Due, Cost, Tags and Pred hide to fit", disabled: true });
  openMenu(anchor, items);
}

/* ---------- Baselines ---------- */
function baselinesMenu(anchor) {
  const p = proj();
  const items = [
    { label: "Save baseline…", hint: "snapshot of today's plan", action: saveBaseline },
  ];
  if (p.baselines.length) {
    items.push({ sep: true }, { heading: "Show on chart" });
    p.baselines.forEach((b) =>
      items.push({
        label: `${b.name} · ${fmtShort(parse(b.date))}`,
        checked: p.activeBaseline === b.id,
        action: () => {
          p.activeBaseline = p.activeBaseline === b.id ? null : b.id;
          render();
        },
      }),
    );
    items.push(
      { heading: "Restore dates from" },
      ...p.baselines.map((b) => ({
        label: b.name,
        action: () => {
          if (!confirm(`Put every task back to its dates in "${b.name}"? (You can undo this.)`))
            return;
          p.tasks.forEach((t) => {
            const d = b.tasks[t.id];
            if (d && !t.summary) [t.start, t.end] = d;
          });
          render();
        },
      })),
    );
    items.push(
      { heading: "Delete" },
      ...p.baselines.map((b) => ({
        label: "Delete “" + b.name + "”",
        danger: true,
        action: () => {
          p.baselines = p.baselines.filter((x) => x !== b);
          if (p.activeBaseline === b.id) p.activeBaseline = null;
          render();
        },
      })),
    );
  }
  openMenu(anchor, items);
}
function saveBaseline() {
  const p = proj();
  const name = prompt("Baseline name:", "Baseline " + (p.baselines.length + 1));
  if (!name) return;
  const b = { id: genId("b"), name: name.trim(), date: fmtISO(todayUTC), tasks: {} };
  p.tasks.forEach((t) => !t.summary && t.start && (b.tasks[t.id] = [t.start, t.end]));
  p.baselines.push(b);
  p.activeBaseline = b.id;
  render();
  toast(`Saved "${b.name}" — grey bars show it on the chart.`);
}

/* ---------- Auto-schedule ---------- */
function openAutoScheduleDialog() {
  const p = proj();
  const s0 = projectStart(p);
  openDialog(
    "Auto-schedule " + p.name,
    `<p class="empty-note">Moves the whole project to start on this date, then lays out every linked task to start as soon as the task it waits for allows (plus any lag), skipping non-working days. Task lengths stay the same.</p>
    ${fieldRow("Project start", `<input type="date" id="asDate" value="${fmtISO(s0 ?? todayUTC)}">`)}
    <div class="dlg-actions"><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="asGo">Schedule</button></div>`,
    (d) => {
      d.querySelector("#asGo").onclick = () => {
        const v = d.querySelector("#asDate").value;
        if (!v) return;
        const base = projectStart(p);
        if (base !== null) {
          const shift = Math.round((parse(v) - base) / DAY);
          p.tasks.forEach((t) => !t.summary && shiftTask(t, shift));
        }
        // snap starts to working days, keeping working-day lengths
        p.tasks.forEach((t) => {
          if (t.summary || !t.start) return;
          const len = durationOf(p, t) || 1;
          const st = nextWork(p, parse(t.start));
          t.start = fmtISO(st);
          t.end = t.milestone ? t.start : fmtISO(addWork(p, st, len - 1));
        });
        autoSchedule(p, true);
        closeDialog();
        render();
        toast("Project scheduled from " + fmtLong(parse(v)));
      };
    },
  );
}

/* ---------- Projects & templates ---------- */
function projectMenu(anchor) {
  openMenu(anchor, [
    { label: "New project…", action: () => openNewProjectDialog() },
    {
      label: "New project from template…",
      action: () => openNewProjectDialog(true),
      disabled: !STATE.templates.length,
    },
    { label: "Duplicate this project…", action: openDuplicateDialog },
    { label: "Save as template…", action: saveAsTemplate },
    { label: "Manage templates…", action: openTemplatesDialog, disabled: !STATE.templates.length },
    { sep: true },
    { label: "Rename project…", action: renameProject },
    { label: "Project folders…", action: openFoldersDialog },
    { sep: true },
    { label: "Delete this project…", danger: true, action: deleteProject },
  ]);
}
function renameProject() {
  const p = proj();
  const name = prompt("Rename project:", p.name);
  if (name === null) return;
  const v = name.trim();
  if (!v || v === p.name) return;
  p.name = v;
  fillProjects();
  render();
}
function deleteProject() {
  if (Object.keys(STATE.projects).length <= 1)
    return alert("This is your only project — create another before deleting this one.");
  const p = proj();
  if (!confirm(`Delete project "${p.name}"? This removes all its tasks. (You can undo this.)`))
    return;
  delete STATE.projects[p.id];
  ovExpanded.delete(p.id);
  STATE.folders.forEach((f) => (f.projectIds = f.projectIds.filter((x) => x !== p.id)));
  STATE.current = Object.keys(STATE.projects)[0];
  clearSelection();
  fillProjects();
  render();
}
function openNewProjectDialog(fromTemplate) {
  const tpls = STATE.templates;
  openDialog(
    fromTemplate ? "New project from template" : "New project",
    `${fieldRow("Project name", `<input type="text" id="npName" value="Untitled project">`)}
    ${fieldRow("Start from", `<select id="npTpl"><option value="">Blank project</option>${tpls.map((t) => `<option value="${t.id}" ${fromTemplate && t === tpls[0] ? "selected" : ""}>Template: ${escapeHtml(t.name)}</option>`).join("")}</select>`)}
    ${fieldRow("Start date", `<input type="date" id="npDate" value="${fmtISO(todayUTC)}">`)}
    <div class="dlg-actions"><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="npGo">Create</button></div>`,
    (d) => {
      d.querySelector("#npName").select();
      d.querySelector("#npGo").onclick = () => {
        const name = d.querySelector("#npName").value.trim() || "Untitled project";
        const tid = d.querySelector("#npTpl").value;
        const date = d.querySelector("#npDate").value || fmtISO(todayUTC);
        let p;
        if (tid) {
          const tp = STATE.templates.find((x) => x.id === tid);
          p = copyProject(tp, name, date);
        } else {
          const st = parse(date);
          p = newProject(name, [
            T("Section 1", 0, { summary: true }),
            T("First task", 1, {
              start: date,
              end: fmtISO(
                addWork(
                  { workdays: [1, 2, 3, 4, 5], holidays: [] },
                  nextWork({ workdays: [1, 2, 3, 4, 5], holidays: [] }, st),
                  4,
                ),
              ),
            }),
          ]);
        }
        STATE.projects[p.id] = p;
        if (folderView) {
          const f = STATE.folders.find((x) => x.id === folderView);
          if (f) f.projectIds.push(p.id);
        }
        STATE.current = p.id;
        clearSelection();
        closeDialog();
        setView("sheet");
        fillProjects();
      };
      d.querySelector("#npName").onkeydown = (e) => {
        if (e.key === "Enter") d.querySelector("#npGo").click();
      };
    },
  );
}
function openDuplicateDialog() {
  const p = proj();
  const s0 = projectStart(p);
  openDialog(
    "Duplicate project",
    `<p class="empty-note">Copies every section, task, subtask, link, milestone, assignee and setting. Pick a new start date to shift all dates.</p>
    ${fieldRow("New name", `<input type="text" id="dpName" value="${escapeHtml(p.name)} (copy)">`)}
    ${fieldRow("Start date", `<input type="date" id="dpDate" value="${s0 !== null ? fmtISO(s0) : fmtISO(todayUTC)}">`)}
    <label class="d-check"><input type="checkbox" id="dpReset"> Reset progress to 0%</label>
    <div class="dlg-actions"><span class="spacer"></span><button class="tool" data-close>Cancel</button><button class="tool primary" id="dpGo">Duplicate</button></div>`,
    (d) => {
      d.querySelector("#dpGo").onclick = () => {
        const c = copyProject(
          p,
          d.querySelector("#dpName").value.trim() || p.name + " (copy)",
          d.querySelector("#dpDate").value,
        );
        if (d.querySelector("#dpReset").checked) c.tasks.forEach((t) => (t.progress = 0));
        const ids = Object.keys(STATE.projects);
        STATE.projects[c.id] = c;
        // place the copy right after the original
        ids.splice(ids.indexOf(p.id) + 1, 0, c.id);
        reorderProjects(ids);
        STATE.current = c.id;
        clearSelection();
        closeDialog();
        fillProjects();
        setView("sheet");
        toast("Duplicated as " + c.name);
      };
    },
  );
}
function saveAsTemplate() {
  const p = proj();
  const name = prompt("Template name:", p.name);
  if (!name) return;
  const tp = copyProject(p, name.trim(), null);
  tp.id = genId("tpl");
  STATE.templates.push(tp);
  render();
  toast(`Saved template "${tp.name}"`);
}
function openTemplatesDialog() {
  const draw = (d) => {
    d.querySelector("#tpList").innerHTML =
      STATE.templates
        .map(
          (t) =>
            `<div class="hrow" data-tp="${t.id}"><input type="text" data-tpn value="${escapeHtml(t.name)}"><span class="empty-note">${t.tasks.filter((x) => !x.summary).length} tasks</span><b data-tpdel>×</b></div>`,
        )
        .join("") || '<p class="empty-note">No templates.</p>';
    d.querySelectorAll("[data-tp]").forEach((row) => {
      const t = STATE.templates.find((x) => x.id === row.dataset.tp);
      row.querySelector("[data-tpn]").onchange = (e) => (
        (t.name = e.target.value.trim() || t.name),
        render()
      );
      row.querySelector("[data-tpdel]").onclick = () => {
        STATE.templates = STATE.templates.filter((x) => x !== t);
        render();
        draw(d);
      };
    });
  };
  openDialog(
    "Templates",
    `<div id="tpList"></div><div class="dlg-actions"><span class="spacer"></span><button class="tool" data-close>Done</button></div>`,
    draw,
    { noFocus: true },
  );
}
