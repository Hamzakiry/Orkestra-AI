let importGates = null,
  plansLoaded = false;
function addGate(panel, source) {
  const area = document.createElement("div"),
    btn = document.createElement("button"),
    status = document.createElement("small");
  area.className = "gate";
  status.setAttribute("role", "status");
  const gate = importGates?.find((g) => g.source === source),
    blocked = !!gate?.blocked;
  status.textContent = !importGates
    ? "Droits indisponibles"
    : (blocked ? "Imports suspendus" : "Imports autorisés") +
      (gate ? " · " + timestamp(gate.changedAt) : "");
  btn.className = "outline";
  btn.disabled = !importGates;
  btn.textContent =
    (blocked ? "Réactiver" : "Suspendre") + " les imports " + source;
  btn.onclick = async () => {
    if (
      busy ||
      !confirm(
        btn.textContent +
          " pour ce profil ? Les rapports déjà reçus restent disponibles.",
      )
    )
      return;
    busy = true;
    btn.disabled = true;
    try {
      await request(api + "setImport", { source, blocked: !blocked });
    } catch (e) {
      status.textContent = e.message;
      btn.disabled = false;
      return;
    } finally {
      busy = false;
    }
    await load();
  };
  area.append(status, btn);
  panel.append(area);
}
function drawSummary() {
  const body = $("summaryBody"),
    total = $("totalTime");
  body.replaceChildren();
  total.textContent = "";
  if (failed || !plansLoaded || unavailable.length) {
    body.textContent = "Bilan incomplet. Actualise les données.";
    return;
  }
  const monday = localTime(selected).startOf("isoWeek"),
    end = monday.clone().add(7, "days");
  const range = (day) =>
    day >= monday.format("YYYY-MM-DD") && day < end.format("YYYY-MM-DD");
  const rows = tasks;
  let done = 0,
    waiting = 0,
    minutes = 0,
    finished = 0;
  for (const a of rows) {
    const start = Date.parse(a.startsAt),
      stop = Date.parse(a.endsAt);
    if (start >= end || stop <= monday) continue;
    const duration = Math.round(
      (Math.min(stop, +end) - Math.max(start, +monday)) / 60000,
    );
    minutes += duration;
    if (a.done) finished += duration;
    if (start >= monday) {
      if (a.done) done++;
      else waiting++;
    }
  }
  const pending = new Set(
      reports.filter((r) => r.decision === "pending").map((r) => r.ID),
    ),
    seen = new Set(),
    deferred = [];
  for (const plan of dayPlans
    .filter((p) => range(p.dayKey))
    .sort((a, b) => a.dayKey.localeCompare(b.dayKey))) {
    for (const task of JSON.parse(plan.settings).items || []) {
      if (task.reportID) {
        if (!pending.has(task.reportID) || seen.has(task.reportID)) continue;
        seen.add(task.reportID);
      }
      deferred.push({ ...task, day: plan.dayKey });
    }
  }
  const time = (n) =>
    n < 60
      ? n + " min"
      : Math.floor(n / 60) +
        " h" +
        (n % 60 ? " " + String(n % 60).padStart(2, "0") : "");
  total.textContent = time(minutes) + " planifiées";
  const metrics = document.createElement("div");
  metrics.className = "metrics";
  for (const [label, value] of [
    ["Terminées", done],
    ["En attente", waiting],
    ["Reportées", deferred.length],
  ]) {
    const el = document.createElement("div"),
      num = document.createElement("strong");
    num.textContent = value;
    el.append(num, label);
    metrics.append(el);
  }
  const note = document.createElement("p");
  note.textContent = minutes
    ? "Durée prévue des activités terminées : " +
      time(finished) +
      " sur " +
      time(minutes) +
      "."
    : "Aucune activité planifiée cette semaine.";
  body.append(metrics, note);
  if (deferred.length) {
    const list = document.createElement("ul");
    for (const t of deferred) {
      const li = document.createElement("li"),
        btn = document.createElement("button");
      btn.className = "outline";
      btn.textContent =
        localTime(t.day).format("DD/MM") +
        " · " +
        t.title +
        " · " +
        time(t.duration);
      btn.onclick = () => {
        selectDay(t.day);
        $("summary").open = false;
      };
      li.append(btn, " " + t.reason);
      list.append(li);
    }
    body.append(list);
  }
  const help = document.createElement("small");
  help.textContent =
    "Les activités sont comptées à leur date de début. Les heures sont limitées à la semaine. Les tâches reportées restent sans créneau après validation du planning.";
  body.append(help);
}
