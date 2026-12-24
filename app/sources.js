const assistants = ["Codex", "Muse"];
let receipts = new Map(),
  unavailable = [],
  receiptError = false;
const timestamp = (v) => localTime(v).format("DD/MM/YYYY · HH:mm:ss");
const channelName = {
  "codex-local": "Dépôt local",
  file: "Import manuel",
  "daily-local": "Point quotidien",
  odata: "OData",
};
function reportTitle(r) {
  if (r.suggestion) return r.suggestion;
  const title = r.summary.split(/[.\n]/)[0] || r.summary;
  return title.length > 82 ? title.slice(0, 79) + "…" : title;
}
function openSources() {
  for (const id of ["agenda", "reports"]) $(id).hidden = true;
  for (const id of ["daily", "history"])
    $(id).setAttribute("aria-pressed", false);
  $("sources").hidden = false;
  $("sourcesTab").setAttribute("aria-pressed", true);
  history.replaceState(null, "", "#assistants");
  window.scrollTo(0, 0);
}
function originLabel(r) {
  const receipt = receipts.get(r.ID);
  return (
    (r.simulation ? "Simulation" : "Données déclarées réelles") +
    " · " +
    (channelName[receipt?.channel] || "Canal inconnu")
  );
}
function drawSources() {
  const inbox = reports
    .filter((r) => receipts.has(r.ID))
    .sort((a, b) =>
      receipts
        .get(b.ID)
        .receivedAt.localeCompare(receipts.get(a.ID).receivedAt),
    );
  $("checked").textContent =
    (profile === "hamza" ? "Hamza" : "Profil de test") +
    " · " +
    timestamp(undefined) +
    " à Casablanca · Vérification des arrivées toutes les 30 s au premier plan";
  $("cards").replaceChildren();
  for (const source of assistants) {
    const isCodex = source === "Codex",
      down = failed || unavailable.includes(source);
    const rows = reports.filter((r) => r.source === source);
    const last = inbox.find((r) => r.source === source);
    const real = inbox.find((r) => r.source === source && !r.simulation);
    const panel = document.createElement("article");
    panel.className = "panel assistant";
    const pending = rows.filter((r) => r.decision === "pending").length;
    const status = down
      ? "Lecture indisponible"
      : receiptError
        ? "Horodatage indisponible"
        : last
          ? originLabel(last)
          : rows.length
            ? "Réception non datée"
            : "Aucun rapport";
    panel.innerHTML =
      '<div class="flex"><span class="symbol ' +
      (isCodex ? "c" : "m") +
      '">' +
      (isCodex ? "‹/›" : "M") +
      '</span><h2 class="grow">' +
      source +
      '</h2><span class="chip">' +
      (down ? "Indisponible" : real && localTime(real.runDate).isSame(localTime(),"day") ? "Reçu aujourd’hui" : "En attente") +
      "</span></div>" +
      "<p>" +
      (isCodex
        ? "Propositions locales à valider avant planification."
        : "Lecture via une session web accessible à Codex ou import JSON.") +
      "</p>" +
      '<div class="stamp"><small>Dernière réception</small><strong>' +
      (last ? timestamp(receipts.get(last.ID).receivedAt) : "—") +
      "</strong><span>" +
      status +
      "</span></div>" +
      "<small>Dernier envoi hors simulation · " +
      (real
        ? timestamp(receipts.get(real.ID).receivedAt)
        : down || receiptError
          ? "Inconnu"
          : "Aucun horodatage") +
      "</small>" +
      '<div class="tools"><span class="grow">' +
      (down
        ? "Réessaie avec Actualiser"
        : rows.length +
          " rapport" +
          (rows.length === 1 ? "" : "s") +
          " · " +
          pending +
          " à valider") +
      "</span><button " +
      (down ? "disabled" : "") +
      ">Voir les rapports →</button></div>";
    panel.querySelector("button").onclick = () => {
      showReports(true);
      $("filter").value = source;
      showList();
    };
    addGate(panel,source);
    $("cards").append(panel);
  }
  const list = $("recent");
  list.replaceChildren();
  for (const r of inbox.slice(0, 6)) {
    const button = document.createElement("button");
    button.className = "row";
    button.innerHTML =
      '<span class="grow"><strong>' +
      r.source +
      " · " +
      esc(reportTitle(r)) +
      "</strong><small>" +
      timestamp(receipts.get(r.ID).receivedAt) +
      " · " +
      originLabel(r) +
      '</small></span><span class="chip">' +
      stateName[r.state] +
      "</span>›";
    button.onclick = () => review(r);
    list.append(button);
  }
  if (!inbox.length)
    list.textContent =
      failed || receiptError
        ? "Historique de réception indisponible."
        : "Aucune réception datée. Les anciens rapports restent dans l’historique.";
  if (unavailable.length || reports.length > inbox.length) {
    const info = document.createElement("p");
    info.textContent = unavailable.length
      ? "Historique incomplet. Lecture indisponible pour " +
        unavailable.join(" et ") +
        "."
      : "Les rapports sans date de réception restent consultables dans l’historique.";
    list.append(info);
  }
}
