let reports = [];
const sourceFor = (activity) =>
  reports.find((r) => r.activityID === activity.ID);
const decisionName = {
  merged: "Fusionnée",
  pending: "À valider",
  declined: "Refusée",
  planned: "Planifiée",
  none: "Sans action",
};
const stateName = { success: "Réussi", partial: "Partiel", error: "Échec" };
function showReports(open) {
  $("sources").hidden = true;
  $("sourcesTab").setAttribute("aria-pressed", false);
  history.replaceState(null, "", open ? "#rapports" : "#agenda");
  $("agenda").hidden = open;
  $("reports").hidden = !open;
  $("daily").setAttribute("aria-pressed", !open);
  $("history").setAttribute("aria-pressed", open);
  if (open) {
    $("filter").value = "";
    showList();
  }
  window.scrollTo(0, 0);
}
function showList() {
  drawSources();
  const pending = candidates(reports);
  drawBrief();
  $("count").textContent = pending.length || "";
  $("queue").replaceChildren();
  for (const r of pending.slice(0, 3)) {
    const btn = document.createElement("button");
    btn.className = "row";
    btn.textContent =
      r.source +
      (partner(r) ? " + " + partner(r).source : "") +
      " · " +
      r.duration +
      " min · " +
      r.suggestion +
      (r.simulation ? " (simulation)" : "");
    btn.onclick = () => review(r);
    $("queue").append(btn);
  }
  if (!pending.length)
    $("queue").textContent = failed
      ? "Service indisponible."
      : "Aucune proposition en attente.";
  const list = $("results"),
    filter = $("filter").value;
  list.replaceChildren();
  for (const r of reports.filter(
    (r) => !filter || r.source === filter || r.decision === filter,
  )) {
    const btn = document.createElement("button");
    btn.className = "report";
    btn.innerHTML =
      '<span class="flex"><b>' +
      r.source +
      "</b>" +
      (r.simulation ? '<span class="badge">Simulation</span>' : "") +
      "<small>" +
      localTime(r.runDate).format("DD/MM/YYYY · HH:mm") +
      "</small></span><strong>" +
      esc(reportTitle(r)) +
      '</strong><span class="excerpt">' +
      esc(r.summary) +
      '</span><span class="flex"><span class="chip">' +
      decisionName[r.decision] +
      "</span><small>" +
      stateName[r.state] +
      '</small><span class="grow"></span>Consulter →</span>';
    btn.onclick = () => review(r);
    list.append(btn);
  }
  if (!list.children.length)
    list.textContent =
      unavailable.includes(filter) || unavailable.length === 2
        ? "Source indisponible. Réessaie depuis l’onglet Assistants."
        : failed
          ? "Lecture impossible. Retourne dans l’agenda pour réessayer."
          : filter
            ? "Aucun rapport pour ce filtre."
            : "Importe un fichier ou essaie les deux exemples.";
}
function review(r) {
  modal(
    r.source + " · " + stateName[r.state],
    "<small>" +
      localTime(r.runDate).format("DD/MM/YYYY HH:mm") +
      " · " +
      esc(r.runId) +
      "</small><p>" +
      esc(r.summary) +
      "</p>" +
      (r.simulation ? '<span class="badge">Simulation</span> ' : "") +
      '<span class="chip">' +
      decisionName[r.decision] +
      "</span>" +
      (r.suggestion
        ? "<p><b>" + esc(r.suggestion) + "</b> · " + r.duration + " min</p>"
        : "") +
      '<div class="flex" id="actions"></div>',
  );
  const action = (id, text, fn) => {
    const b = document.createElement("button");
    b.id = id;
    b.className = id === "no" ? "outline" : "primary";
    b.textContent = text;
    b.onclick = fn;
    $("actions").append(b);
  };
  const other = partner(r);
  if (other)
    action("partner", "Rapport associé · " + other.source, () => review(other));
  if (r.decision === "pending") {
    action("plan", "Choisir un créneau", () => edit(-1, r));
    action("no", "Refuser", () => send("decline", { reportID: r.ID }));
  } else if (r.activityID) {
    const i = tasks.findIndex((t) => t.ID === r.activityID);
    if (i >= 0)
      action("linked", "Voir la tâche", () => {
        showReports(false);
        selectDay(values(tasks[i]).day);
        details(i);
      });
  }
}
async function importBatch(files) {
  if (busy) return;
  const notice = $("notice");
  notice.textContent = "Lecture en cours…";
  busy = true;
  try {
    if (files.length > 20) throw Error("Maximum 20 fichiers.");
    const list = [];
    for (const file of files) {
      if (file.size > 128000) throw Error("Fichier trop volumineux.");
      const text = await file.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw Error("JSON illisible dans " + (file.name || "un exemple") + ".");
      }
      list.push(...(Array.isArray(data) ? data : [data]));
    }
    const payload = JSON.stringify(list);
    if (new Blob([payload]).size > 128000)
      throw Error("Le lot dépasse 128 Ko.");
    const { value: n } = await request(api + "importReports", { payload });
    $("filter").value = "";
    notice.textContent =
      n +
      " rapport" +
      (n === 1 ? " importé" : "s importés") +
      " · " +
      (list.length - n) +
      " déjà présent(s).";
  } catch (e) {
    notice.textContent = e.message;
    if(box.open && $("pasteText")) $("error").textContent=e.message;
    return;
  } finally {
    busy = false;
  }
  await load();
}
document.getElementById("tryPair").onclick = async () => {
  try {
    const res = await fetch("exemples/comparaison.json");
    if (!res.ok) throw Error();
    showReports(true);
    await importBatch([res]);
    if (merges && similarPair(reports, merges).length) showReports(false);
  } catch {
    $("morning").textContent = "Exemples indisponibles.";
  }
};
document.getElementById("filter").onchange = showList;
document.getElementById("upload").onclick = () =>
  document.getElementById("file").click();
document.getElementById("file").onchange = (e) => {
  const files = Array.from(e.target.files);
  e.target.value = "";
  if (files.length) importBatch(files);
};
document.getElementById("examples").onclick = async () => {
  try {
    await importBatch(
      await Promise.all(
        ["muse", "codex"].map((name) => fetch("exemples/" + name + ".json")),
      ),
    );
  } catch {
    $("notice").textContent = "Exemples indisponibles.";
  }
};
