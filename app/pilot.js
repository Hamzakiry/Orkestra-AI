const pilotKey = () => "orkestra.mornings.v1." + profile;
let timer = null;
function pilotRows() {
  const rows = JSON.parse(localStorage.getItem(pilotKey()) || "[]");
  if (
    !Array.isArray(rows) ||
    !rows.every(
      (r) =>
        /^\d{4}-\d\d-\d\d$/.test(r.day) &&
        Number.isFinite(r.seconds) &&
        r.seconds >= 0 &&
        Number.isInteger(r.changes) &&
        r.changes >= 0,
    )
  )
    throw Error();
  return rows;
}
function drawPilot() {
  if (timer && (timer.profile !== profile || timer.day !== today()))
    timer = null;
  const msg = $("pilotStatus"),
    button = $("chrono");
  let rows;
  try {
    rows = pilotRows();
  } catch {
    msg.textContent = "Relevé indisponible dans ce navigateur.";
    button.disabled = $("pilotExport").disabled = true;
    $("pilotDays").replaceChildren();
    $("pilotResult").textContent = $("pilotCount").textContent = "";
    $("pilotForm").hidden = true;
    return;
  }
  const recorded = rows.some((r) => r.day === today()),
    finished = rows.length >= 5;
  if (recorded || finished) timer = null;
  $("pilotCount").textContent = rows.length + " / 5";
  button.disabled =
    failed ||
    recorded ||
    finished ||
    timer?.seconds !== undefined ||
    selected !== today();
  button.textContent = timer ? "Action identifiée" : "Démarrer";
  $("cancelTimer").hidden = !timer;
  $("pilotForm").hidden = timer?.seconds === undefined;
  $("pilotExport").disabled = !rows.length;
  msg.textContent = timer
    ? timer.seconds === undefined
      ? "Chronomètre en cours…"
      : timer.seconds + " s pour choisir la prochaine action."
    : finished
      ? "Cinq matinées enregistrées."
      : recorded
        ? "Mesure du jour enregistrée."
        : selected !== today()
          ? "Reviens à la date du jour pour démarrer."
          : "";
  $("pilotDays").replaceChildren();
  for (const row of rows) {
    const li = document.createElement("li");
    li.textContent =
      localTime(row.day).format("DD/MM/YYYY") +
      " · " +
      row.seconds +
      " s · corrections : " +
      row.changes;
    $("pilotDays").append(li);
  }
  $("pilotResult").textContent = rows.length
    ? "Temps moyen : " +
      (rows.reduce((s, r) => s + r.seconds, 0) / rows.length).toFixed(1) +
      " s · Corrections au total : " +
      rows.reduce((s, r) => s + r.changes, 0)
    : "";
}
document.getElementById("chrono").onclick = () => {
  if (!timer) timer = { profile, day: today(), start: performance.now() };
  else timer.seconds = Math.round((performance.now() - timer.start) / 100) / 10;
  $("changes").value = "";
  drawPilot();
};
document.getElementById("cancelTimer").onclick = () => {
  timer = null;
  drawPilot();
};
document.getElementById("pilotForm").onsubmit = (e) => {
  e.preventDefault();
  if (
    !timer ||
    timer.profile !== profile ||
    timer.day !== today() ||
    timer.seconds === undefined
  )
    return drawPilot();
  try {
    const rows = pilotRows();
    if (rows.length >= 5 || rows.some((r) => r.day === today()))
      return drawPilot();
    rows.push({
      day: timer.day,
      seconds: timer.seconds,
      changes: $("changes").valueAsNumber,
    });
    localStorage.setItem(pilotKey(), JSON.stringify(rows));
    timer = null;
    drawPilot();
  } catch {
    $("pilotStatus").textContent =
      "Enregistrement impossible. Vérifie le stockage du navigateur.";
  }
};
document.getElementById("pilotExport").onclick = () => {
  const rows = pilotRows(),
    a = document.createElement("a");
  const csv = [
    "profil;jour;secondes;corrections",
    ...rows.map((r) =>
      [profile, r.day, String(r.seconds).replace(".", ","), r.changes].join(
        ";",
      ),
    ),
  ].join("\r\n");
  a.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = "Orkestra-pilote-" + profile + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};
