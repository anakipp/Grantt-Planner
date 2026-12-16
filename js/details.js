/* =====================================================================
   details.js — the Task details pane on the right (bottom sheet on
   phones). Shows one task, one section, or bulk edit for a multi-select.
   ===================================================================== */

let detailsOpen = true; // closed with ×, reopens on the next selection
function renderDetails(force) {
  if (force) detailsOpen = true;
  const show = (viewMode === "sheet" || viewMode === "board") && selected.size > 0 && detailsOpen;
  document.body.classList.toggle("details-on", show);
  if (!show) {
    detailsEl.innerHTML = "";
    return;
  }
  if (selected.size > 1) return renderBulk();
  const t = taskById(selectedId);
  if (!t) {
    detailsEl.innerHTML = "";
    document.body.classList.remove("details-on");
    return;
  }
  if (t.level === 0) return renderSectionDetails(t);
  renderTaskDetails(t);
}
const fieldRow = (label, html, cls = "") =>
  `<div class="d-field ${cls}"><label>${label}</label>${html}</div>`;
function paneHead(title) {
  return `<div class="d-head"><b>${title}</b><button class="iconbtn" id="dClose" aria-label="Close details">×</button></div>`;
}
function wirePaneClose() {
  document.getElementById("dClose").onclick = () => {
    detailsOpen = false;
    renderDetails();
  };
}
function colorPicker(current, id) {
  const pal = STATE.settings.palette;
  return `<div class="swatches" id="${id}">${pal
    .map(
      (c) =>
        `<button class="sw ${current === c ? "on" : ""}" data-color="${c}" style="background:${c}" aria-label="Color ${c}"></button>`,
    )
    .join(
      "",
    )}<label class="sw custom" title="Any color"><input type="color" value="${current || "#5b7b8a"}" data-colorpick></label><button class="sw reset ${!current ? "on" : ""}" data-color="" title="Default color">↺</button></div>`;
}
function wireColorPicker(id, onPick) {
  const box = document.getElementById(id);
  box
    .querySelectorAll("[data-color]")
    .forEach((b) => (b.onclick = () => onPick(b.dataset.color || null)));
  box.querySelector("[data-colorpick]").onchange = (e) => onPick(e.target.value);
}
function nameInput(t) {
  const n = document.getElementById("dName");
  n.oninput = () => (t.name = n.value);
  n.onchange = () => {
    t.name = n.value.trim() || "Untitled";
    render();
  };
  n.onkeydown = (ev) => {
    if (ev.key === "Enter") n.blur();
  };
}

/* ---------- a section (phase) ---------- */
function renderSectionDetails(t) {
  const i = indexOf(t.id);
  const kids = descendants(i)
    .map((j) => tasks()[j])
    .filter((k) => !k.summary);
  detailsEl.innerHTML =
    paneHead("Section") +
    fieldRow("Name", `<input type="text" id="dName" value="${escapeHtml(t.name)}">`) +
    `<div class="d-stats"><span>${kids.length} task${kids.length === 1 ? "" : "s"}</span><span>${t.start ? fmtShort(parse(t.start)) + " – " + fmtShort(parse(t.end)) : "no dates"}</span><span>${t.progress || 0}% done</span>${t._hours ? `<span>${fmtNum(t._hours)} h</span>` : ""}${t._cost ? `<span>${money(t._cost)}</span>` : ""}</div>` +
    `<p class="empty-note">A section's dates come from its tasks.</p>` +
    fieldRow("Section color (used by its tasks)", colorPicker(t.color, "dCol")) +
    fieldRow(
      "Assign everyone in the section",
      `<select id="dAsgAll"><option value="">Choose…</option>${memberOptions()}<option value="__new">+ New person or resource…</option></select>`,
    ) +
    `<div class="d-actions"><button class="tool" id="dAddTask">+ Task in section</button><button class="tool" id="dDup">Duplicate</button><button class="tool del" id="dDel">Delete section</button></div>`;
  wirePaneClose();
  nameInput(t);
  wireColorPicker("dCol", (c) => {
    t.color = c;
    render();
  });
  document.getElementById("dAsgAll").onchange = (e) => {
    let v = e.target.value;
    if (v === "__new") {
      const m = promptNewMember();
      if (!m) return render();
      v = m.id;
    }
    if (!v) return;
    kids.forEach((k) => {
      if (!k.assignees.includes(v)) k.assignees.push(v);
    });
    render();
  };
  document.getElementById("dAddTask").onclick = () => addTaskInSection(t.id);
  document.getElementById("dDup").onclick = duplicateSelected;
  document.getElementById("dDel").onclick = () => deleteTasks([t.id]);
}
function promptNewMember() {
  const name = prompt("Name of the person, role, team, vendor or equipment:");
  if (!name || !name.trim()) return null;
  let kind = "person";
  const k = prompt("Type? person, role, team, vendor or equipment", "person");
  if (k && MEMBER_KINDS[k.trim().toLowerCase()]) kind = k.trim().toLowerCase();
  return memberFor(name, kind);
}

/* ---------- a task ---------- */
function renderTaskDetails(t) {
  const p = proj();
  const leaf = !t.summary;
  const links = linksOf(t);
  const depRows = links
    .map((l) => {
      const pr = taskById(l.pid);
      if (!pr) return "";
      const n = p.tasks.indexOf(pr) + 1;
      return `<div class="dep" data-dep="${l.pid}"><span class="dep-n">${n}</span><span class="dep-name">${escapeHtml(pr.name)}</span>
        <select data-deptype title="Finish→Start: starts after it ends. Start→Start: starts after it starts."><option value="FS" ${l.type === "FS" ? "selected" : ""}>Finish→Start</option><option value="SS" ${l.type === "SS" ? "selected" : ""}>Start→Start</option></select>
        <input type="number" data-deplag value="${l.lag}" title="Lag in working days (negative = lead)"><span class="unit">d</span><b data-undep title="Remove link">×</b></div>`;
    })
    .join("");
  const cands = p.tasks.filter(
    (x) =>
      !x.summary && x.id !== t.id && !t.deps.includes(x.id) && !predecessorChainHas(x.id, t.id),
  );
  const depAdd = `<select id="dDepAdd"><option value="">+ Add predecessor…</option>${cands.map((x) => `<option value="${x.id}">${p.tasks.indexOf(x) + 1}. ${escapeHtml(x.name)}</option>`).join("")}</select>`;
  const succs = p.tasks.filter((x) => x.deps.includes(t.id));
  const asg = t.assignees
    .map(
      (m) =>
        `<span class="chip">${memberChip(m)}${escapeHtml(memberName(m))}<b data-unasg="${m}" title="Remove">×</b></span>`,
    )
    .join("");
  const custom = STATE.fields
    .map((f) => {
      const v = t.custom[f.id];
      let inp;
      if (f.type === "checkbox")
        inp = `<input type="checkbox" data-cf="${f.id}" ${v ? "checked" : ""}>`;
      else if (f.type === "dropdown")
        inp = `<select data-cf="${f.id}"><option value=""></option>${(f.options || []).map((o) => `<option ${v === o ? "selected" : ""}>${escapeHtml(o)}</option>`).join("")}</select>`;
      else
        inp = `<input type="${f.type === "text" ? "text" : "number"}" data-cf="${f.id}" value="${escapeHtml(v ?? "")}" ${f.type === "integer" ? 'step="1"' : 'step="any"'}>`;
      return fieldRow(escapeHtml(f.name), inp);
    })
    .join("");
  const n = p.tasks.indexOf(t) + 1;
  detailsEl.innerHTML =
    paneHead(`${leaf ? "Task" : "Parent task"} <span class="dnum-badge">#${n}</span>`) +
    fieldRow("Name", `<input type="text" id="dName" value="${escapeHtml(t.name)}">`) +
    (leaf
      ? `<div class="d-row">
          <label class="d-check"><input type="checkbox" id="dDone" ${isDone(t) ? "checked" : ""}> Complete</label>
          <label class="d-check"><input type="checkbox" id="dMs" ${t.milestone ? "checked" : ""}> Milestone ◆</label></div>
        <div class="d-row">${fieldRow("Start", `<input type="date" id="dStart" value="${t.start || ""}">`)}${t.milestone ? "" : fieldRow("Due", `<input type="date" id="dEnd" value="${t.end || ""}">`) + fieldRow("Days", `<input type="number" id="dDur" min="1" value="${t.start ? durationOf(p, t) || 1 : 1}">`, "narrow")}</div>
        ${fieldRow(`Progress <span id="dPctV">${t.progress || 0}%</span>`, `<input type="range" id="dPct" min="0" max="100" step="5" value="${t.progress || 0}">`)}`
      : `<div class="d-stats"><span>${t.start ? fmtShort(parse(t.start)) + " – " + fmtShort(parse(t.end)) : "no dates"}</span><span>${t.progress || 0}% done</span></div><p class="empty-note">Dates, progress, hours and cost come from its subtasks.</p>`) +
    (leaf
      ? fieldRow(
          "Assignees",
          `<div class="chips">${asg}</div><select id="dAsgAdd"><option value="">+ Assign…</option>${memberOptions(t.assignees)}<option value="__new">+ New person or resource…</option></select>`,
        ) +
        `<div class="d-row">${fieldRow("Est. hours", `<input type="number" id="dHours" min="0" step="0.5" value="${t.hours ?? ""}">`, "narrow")}${fieldRow("Fixed cost", `<input type="number" id="dFixed" min="0" step="any" value="${t.fixedCost ?? ""}">`, "narrow")}${fieldRow("Est. cost", `<div class="ro">${money(t._cost) || "—"}</div>`, "narrow")}</div>` +
        `<div class="d-row">${fieldRow("Priority", levelSelect("dPri", t.priority), "narrow")}${fieldRow("Risk", levelSelect("dRisk", t.risk), "narrow")}</div>` +
        fieldRow(
          "Tags",
          `<input type="text" id="dTags" list="dTagList" value="${escapeHtml(t.tags.join(", "))}" placeholder="comma, separated"><datalist id="dTagList">${allTags()
            .map((g) => `<option value="${escapeHtml(g)}">`)
            .join("")}</datalist>`,
        )
      : `<div class="d-stats">${t._hours ? `<span>${fmtNum(t._hours)} h</span>` : ""}${t._cost ? `<span>${money(t._cost)}</span>` : ""}</div>`) +
    fieldRow(leaf ? "Bar color" : "Bracket color", colorPicker(t.color, "dCol")) +
    (leaf
      ? fieldRow("Waits for (predecessors)", `<div class="deps">${depRows}</div>${depAdd}`) +
        (succs.length
          ? `<div class="d-succ">Needed by: ${succs.map((x) => escapeHtml(x.name)).join(", ")}</div>`
          : "")
      : "") +
    (leaf ? custom : "") +
    `<div class="d-actions">
      <button class="tool" id="dOut" title="Outdent (Shift+Tab)">⇤ Outdent</button><button class="tool" id="dIn" title="Indent (Tab)">Indent ⇥</button>
      <button class="tool" id="dSub">+ Subtask</button><button class="tool" id="dDup">Duplicate</button><button class="tool del" id="dDel">Delete</button></div>`;
  wirePaneClose();
  nameInput(t);
  const $ = (id) => document.getElementById(id);
  if (leaf) {
    $("dDone").onchange = () => {
      t.progress = $("dDone").checked ? 100 : 0;
      render();
    };
    $("dMs").onchange = () => {
      t.milestone = $("dMs").checked;
      if (t.milestone && t.start) t.end = t.start;
      render();
    };
    $("dStart").onchange = () => {
      setStart(t, $("dStart").value, p);
      render();
    };
    if ($("dEnd"))
      $("dEnd").onchange = () => {
        setEnd(t, $("dEnd").value);
        render();
      };
    if ($("dDur"))
      $("dDur").onchange = () => {
        setDuration(t, $("dDur").value, p);
        render();
      };
    $("dPct").oninput = () => ($("dPctV").textContent = $("dPct").value + "%");
    $("dPct").onchange = () => {
      setProgress(t, $("dPct").value);
      render();
    };
    $("dAsgAdd").onchange = () => {
      let v = $("dAsgAdd").value;
      if (v === "__new") {
        const m = promptNewMember();
        if (!m) return render();
        v = m.id;
      }
      if (v && !t.assignees.includes(v)) t.assignees.push(v);
      render();
    };
    detailsEl.querySelectorAll("[data-unasg]").forEach(
      (b) =>
        (b.onclick = () => {
          t.assignees = t.assignees.filter((m) => m !== b.dataset.unasg);
          render();
        }),
    );
    $("dHours").onchange = () => {
      t.hours = $("dHours").value === "" ? null : Math.max(0, +$("dHours").value);
      render();
    };
    $("dFixed").onchange = () => {
      t.fixedCost = $("dFixed").value === "" ? null : Math.max(0, +$("dFixed").value);
      render();
    };
    $("dPri").onchange = () => {
      t.priority = $("dPri").value ? +$("dPri").value : null;
      render();
    };
    $("dRisk").onchange = () => {
      t.risk = $("dRisk").value ? +$("dRisk").value : null;
      render();
    };
    $("dTags").onchange = () => {
      t.tags = [
        ...new Set(
          $("dTags")
            .value.split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ];
      render();
    };
    $("dDepAdd").onchange = () => {
      if ($("dDepAdd").value) addLink(t, $("dDepAdd").value);
      render();
    };
    detailsEl.querySelectorAll("[data-dep]").forEach((row) => {
      const pid = row.dataset.dep;
      const upd = () => {
        const type = row.querySelector("[data-deptype]").value;
        const lag = Math.round(+row.querySelector("[data-deplag]").value || 0);
        if (type === "FS" && !lag) delete t.depInfo[pid];
        else t.depInfo[pid] = { type, lag };
        render();
      };
      row.querySelector("[data-deptype]").onchange = upd;
      row.querySelector("[data-deplag]").onchange = upd;
      row.querySelector("[data-undep]").onclick = () => {
        removeLink(t, pid);
        render();
      };
    });
    detailsEl.querySelectorAll("[data-cf]").forEach((el) => {
      el.onchange = () => {
        const f = STATE.fields.find((x) => x.id === el.dataset.cf);
        if (f.type === "checkbox") t.custom[f.id] = el.checked;
        else if (el.value === "") delete t.custom[f.id];
        else if (f.type === "text" || f.type === "dropdown") t.custom[f.id] = el.value;
        else t.custom[f.id] = f.type === "integer" ? Math.round(+el.value) : +el.value;
        render();
      };
    });
  }
  wireColorPicker("dCol", (c) => {
    t.color = c;
    render();
  });
  $("dIn").onclick = () => indentSelected(1);
  $("dOut").onclick = () => indentSelected(-1);
  $("dSub").onclick = () => addSubtask(t.id);
  $("dDup").onclick = duplicateSelected;
  $("dDel").onclick = () => deleteTasks([t.id]);
}
function levelSelect(id, v) {
  return `<select id="${id}"><option value=""></option>${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${v === n ? "selected" : ""}>${n}</option>`).join("")}</select>`;
}

/* ---------- several tasks: bulk edit ---------- */
function renderBulk() {
  const list = selectedTasks();
  const leaves = list.filter((t) => !t.summary);
  detailsEl.innerHTML =
    paneHead(`${list.length} selected`) +
    `<p class="empty-note">Changes apply to all ${leaves.length} selected task${leaves.length === 1 ? "" : "s"} (sections and parent tasks are skipped).</p>` +
    `<div class="d-row">${fieldRow("Move dates by", `<input type="number" id="bShift" value="0" step="1">`, "narrow")}<button class="tool" id="bShiftGo">Move</button></div>` +
    `<div class="d-row">${fieldRow("Set start", `<input type="date" id="bStart">`)}${fieldRow("Set due", `<input type="date" id="bEnd">`)}</div>` +
    `<div class="d-row"><button class="tool" id="bClear">Remove dates</button><button class="tool" id="bDoneAll">Mark complete</button><button class="tool" id="bOpenAll">Mark not started</button></div>` +
    fieldRow(
      "Add assignee",
      `<select id="bAsg"><option value="">Choose…</option>${memberOptions()}<option value="__new">+ New person or resource…</option></select>`,
    ) +
    `<div class="d-row"><button class="tool" id="bUnasg">Remove all assignees</button></div>` +
    `<div class="d-row">${fieldRow(
      "Add tag",
      `<input type="text" id="bTag" list="bTagList"><datalist id="bTagList">${allTags()
        .map((g) => `<option value="${escapeHtml(g)}">`)
        .join("")}</datalist>`,
    )}${fieldRow("Priority", levelSelect("bPri", null), "narrow")}${fieldRow("Risk", levelSelect("bRisk", null), "narrow")}</div>` +
    fieldRow("Bar color", colorPicker(null, "bCol")) +
    STATE.fields
      .map((f) =>
        fieldRow(
          escapeHtml(f.name),
          f.type === "checkbox"
            ? `<select data-bcf="${f.id}"><option value=""></option><option value="1">Checked</option><option value="0">Unchecked</option></select>`
            : f.type === "dropdown"
              ? `<select data-bcf="${f.id}"><option value=""></option>${(f.options || []).map((o) => `<option>${escapeHtml(o)}</option>`).join("")}</select>`
              : `<input data-bcf="${f.id}" type="${f.type === "text" ? "text" : "number"}">`,
        ),
      )
      .join("") +
    `<div class="d-actions"><button class="tool" id="bOut">⇤ Outdent</button><button class="tool" id="bIn">Indent ⇥</button><button class="tool" id="bChain" title="Each task waits for the one above it">Link in a chain</button><button class="tool" id="bDup">Duplicate</button><button class="tool del" id="bDel">Delete</button></div>`;
  wirePaneClose();
  const $ = (id) => document.getElementById(id);
  const each = (fn) => {
    leaves.forEach(fn);
    render();
  };
  $("bShiftGo").onclick = () => {
    const n = Math.round(+$("bShift").value || 0);
    if (n) each((t) => shiftTask(t, n));
  };
  $("bStart").onchange = () => each((t) => setStart(t, $("bStart").value));
  $("bEnd").onchange = () => each((t) => setEnd(t, $("bEnd").value));
  $("bClear").onclick = () =>
    each((t) => {
      t.start = t.end = null;
    });
  $("bDoneAll").onclick = () => each((t) => (t.progress = 100));
  $("bOpenAll").onclick = () => each((t) => (t.progress = 0));
  $("bAsg").onchange = () => {
    let v = $("bAsg").value;
    if (v === "__new") {
      const m = promptNewMember();
      if (!m) return;
      v = m.id;
    }
    if (v) each((t) => !t.assignees.includes(v) && t.assignees.push(v));
  };
  $("bUnasg").onclick = () => each((t) => (t.assignees = []));
  $("bTag").onchange = () => {
    const g = $("bTag").value.trim();
    if (g) each((t) => !t.tags.includes(g) && t.tags.push(g));
  };
  $("bPri").onchange = () => each((t) => (t.priority = $("bPri").value ? +$("bPri").value : null));
  $("bRisk").onchange = () => each((t) => (t.risk = $("bRisk").value ? +$("bRisk").value : null));
  wireColorPicker("bCol", (c) => each((t) => (t.color = c)));
  detailsEl.querySelectorAll("[data-bcf]").forEach((el) => {
    el.onchange = () => {
      const f = STATE.fields.find((x) => x.id === el.dataset.bcf);
      each((t) => {
        if (f.type === "checkbox") t.custom[f.id] = el.value === "1";
        else if (el.value === "") delete t.custom[f.id];
        else t.custom[f.id] = f.type === "text" || f.type === "dropdown" ? el.value : +el.value;
      });
    };
  });
  $("bIn").onclick = () => indentSelected(1);
  $("bOut").onclick = () => indentSelected(-1);
  $("bChain").onclick = chainSelected;
  $("bDup").onclick = duplicateSelected;
  $("bDel").onclick = () => deleteTasks([...selected]);
}
