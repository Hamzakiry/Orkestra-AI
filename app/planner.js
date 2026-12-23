let dayPlans = [];
function drawHours() {
  const note = $("hoursNote");
  const row = dayPlans.find((r) => r.dayKey === selected);
  const cfg = JSON.parse(row?.settings || "{}");
  note.hidden = !cfg.from;
  if (note.hidden) return;
  const left = cfg.items.filter(
    (i) =>
      !i.reportID ||
      reports.some((r) => r.ID === i.reportID && r.decision === "pending"),
  ).length;
  note.textContent = [
    "Disponibilité · " + cfg.from + " – " + cfg.to,
    ...cfg.pauses.map((p) => "Pause · " + p.from + " – " + p.to),
    ...(left ? [left + " à replanifier"] : []),
  ].join("   /   ");
}
async function openPlanner() {
  if (busy) return;
  const day = selected;
  busy = true;
  try {
    const rows = await collection(
      "DayPlans?$filter=dayKey%20eq%20'" + day + "'",
    );
    const row = rows[0],
      saved = JSON.parse(row?.settings || "{}");
    const options = candidates(reports);
    const draft = {
      day,
      revision: row?.revision || 0,
      from: saved.from || "09:00",
      to: saved.to || "18:00",
      pauses: saved.pauses || [],
      items: (saved.items || []).filter(
        (i) => !i.reportID || options.some((r) => r.ID === i.reportID),
      ),
    };
    editDay(draft, row?.canUndo, options);
  } catch (e) {
    $("warning").textContent = e.message || "Planning indisponible.";
  } finally {
    busy = false;
  }
}
function editDay(d, undo, options) {
  const time = (name, value, label) =>
    "<label>" +
    label +
    '<input class="' +
    name +
    '" type="time" value="' +
    value +
    '"></label>';
  modal(
    "Organiser le " + localTime(d.day).format("DD/MM/YYYY"),
    '<div class="organize"><small>Heure de Casablanca · Les activités existantes restent en place.</small><h3>Disponibilité</h3><div class="hours">' +
      time("from", d.from, "Début") +
      time("to", d.to, "Fin") +
      '</div><div id="rests"></div><button id="pause" class="link">＋ Ajouter une pause</button><h3>Tâches à placer</h3><div id="drafts"></div><div class="flex"><button class="outline" id="newDraft">＋ Tâche</button><select id="suggest" aria-label="Ajouter une suggestion"><option value="">Muse et Codex…</option>' +
      options
        .map(
          (r, i) =>
            '<option value="' +
            i +
            '">' +
            r.source +
            (r.simulation ? " · Simulation" : "") +
            " · " +
            esc(r.suggestion) +
            "</option>",
        )
        .join("") +
      '</select></div><p>Les échéances les plus proches passent en premier. À heure égale, la priorité départage les tâches.</p><button class="primary" id="calculate">Comparer avant de valider</button>' +
      (undo
        ? '<button class="link" id="undoDay">Annuler la dernière validation</button>'
        : "") +
      "</div>",
  );
  const field = (el, cls) => el.querySelector("." + cls);
  function add(parent, html) {
    const el = document.createElement("div");
    el.className = "draft";
    el.innerHTML = html + '<button class="link discard">Retirer</button>';
    field(el, "discard").onclick = () => {
      el.remove();
      refresh();
    };
    $(parent).append(el);
    return el;
  }
  function refresh() {
    Array.from($("suggest").options)
      .slice(1)
      .forEach(
        (o, i) =>
          (o.disabled = Array.from($("drafts").children).some(
            (e) => e.report === options[i].ID,
          )),
      );
  }
  function pause(p) {
    add(
      "rests",
      '<div class="hours">' +
        time("from", p.from, "Pause de") +
        time("to", p.to, "à") +
        "</div>",
    );
  }
  function item(i) {
    const el = add(
      "drafts",
      (i.reportID
        ? "<small>" +
          esc(i.source) +
          (i.simulation ? " · Simulation" : "") +
          "</small>"
        : "") +
        '<label>Tâche<input class="taskName" maxlength="90" value="' +
        esc(i.title) +
        '"></label><div class="hours"><label>Minutes<input class="duration" type="number" min="1" max="1440" value="' +
        i.duration +
        '"></label>' +
        time("due", i.due || "", "Fin au plus tard") +
        '</div><label>Priorité <select class="priority"><option value="1">Haute</option><option value="2">Normale</option><option value="3">Basse</option></select></label>',
    );
    el.report = i.reportID || null;
    field(el, "priority").value = i.priority;
    if (i.reportID) {
      field(el, "taskName").readOnly = true;
      field(el, "duration").readOnly = true;
    }
    refresh();
    return el;
  }
  d.pauses.forEach(pause);
  d.items.forEach(item);
  $("pause").onclick = () => pause({ from: "12:00", to: "13:00" });
  $("newDraft").onclick = () =>
    field(item({ title: "", priority: 2, duration: 30 }), "taskName").focus();
  $("suggest").onchange = (e) => {
    if (!e.target.value) return;
    const r = options[e.target.value];
    e.target.value = "";
    item({
      title: r.suggestion,
      reportID: r.ID,
      simulation: r.simulation,
      source: r.source,
      duration: r.duration,
      priority: 2,
    });
  };
  if (undo)
    $("undoDay").onclick = () => {
      modal(
        "Annuler la dernière validation ?",
        '<p>Les tâches ajoutées par cette validation seront retirées et les horaires précédents rétablis. Les suggestions liées redeviendront disponibles.</p><div class="flex"><button class="primary" id="restore">Confirmer l’annulation</button><button class="outline" onclick="box.close()">Retour</button></div>',
      );
      $("restore").onclick = () =>
        send("undoPlan", { dayKey: d.day, revision: d.revision });
    };
  $("calculate").onclick = async (e) => {
    const btn = e.currentTarget;
    if (busy) return;
    const span = (el) => ({
      from: field(el, "from").value,
      to: field(el, "to").value,
    });
    Object.assign(d, span(box), {
      pauses: Array.from($("rests").children, span),
      items: Array.from($("drafts").children, (el) => ({
        title: field(el, "taskName").value,
        duration: +field(el, "duration").value,
        due: field(el, "due").value,
        priority: +field(el, "priority").value,
        reportID: el.report,
        source: options.find((o) => o.ID === el.report)?.source || null,
        simulation: !!options.find((o) => o.ID === el.report)?.simulation,
      })),
    });
    const payload = JSON.stringify(d);
    btn.disabled = true;
    busy = true;
    try {
      const { value: preview } = await request(api + "propose", { payload });
      if (!box.open || !btn.isConnected) return;
      const { plan } = JSON.parse(preview);
      const line = (r) =>
        '<div class="slot"><b>' +
        localTime(r.startsAt).format("HH:mm") +
        " – " +
        localTime(r.endsAt).format("HH:mm") +
        "</b>" +
        esc(r.title) +
        (r.locked ? " · Fixe" : "") +
        "</div>";
      const after = [...plan.before, ...plan.added].sort((a, b) =>
        a.startsAt.localeCompare(b.startsAt),
      );
      const entry = (r) =>
        '<div class="proposed">' +
        line(r) +
        "<small>Ajout" +
        (r.source ? " · " + esc(r.source) : "") +
        (r.simulation ? " · Simulation" : "") +
        "</small></div>";
      modal(
        "Planning du " + localTime(d.day).format("DD/MM"),
        '<div class="organize"><b>' +
          d.from +
          " – " +
          d.to +
          "</b>" +
          d.pauses
            .map((p) => "<div>Pause · " + p.from + " – " + p.to + "</div>")
            .join("") +
          '<div class="compareDays"><section><h3>Avant</h3>' +
          (plan.before.map(line).join("") || "Libre") +
          "</section><section><h3>Après</h3>" +
          (after.map((r) => (r.ID ? line(r) : entry(r))).join("") || "Libre") +
          "</section></div>" +
          (plan.skipped.length
            ? "<h3>Non planifiées</h3>" +
              plan.skipped
                .map(
                  (r) =>
                    "<p><b>" +
                    esc(r.title) +
                    "</b> · " +
                    r.duration +
                    " min<br>" +
                    r.reason +
                    "</p>",
                )
                .join("")
            : "") +
          '<p>La validation enregistre les horaires et conserve les tâches non placées pour cette journée.</p><div class="flex"><button class="primary" id="applyDay">Valider' +
          (plan.added.length
            ? " les ajouts (" + plan.added.length + ")"
            : " les horaires") +
          '</button><button class="outline" id="revise">Modifier</button><button class="link" id="discardDay">Refuser</button></div></div>',
      );
      $("applyDay").onclick = () =>
        send("approvePlan", { payload, preview }, d.day);
      $("discardDay").onclick = () => box.close();
      $("revise").onclick = () => editDay(d, undo, options);
    } catch (err) {
      if (btn.isConnected) $("error").textContent = err.message;
    } finally {
      busy = false;
      btn.disabled = false;
    }
  };
}
