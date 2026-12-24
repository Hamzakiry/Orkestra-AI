function render() {
  drawWork();
  drawCalendar();
  drawSummary();
  drawPilot();
  drawHours();
  const local = today(),
    time = localTime().format("HH:mm"),
    now = selected === local ? minutes(time) : selected < local ? 1440 : -1;
  $("picker").value = selected;
  $("day").textContent =
    new Date(selected).toLocaleDateString("fr-FR", {
      dateStyle: "full",
      timeZone: "UTC",
    }) +
    " · " +
    time +
    " à Casablanca";
  const rows = segments(selected);
  const current = rows.find(
    (a) => !a.done && a.start <= now && a.start + a.duration > now,
  );
  const next = rows.find((a) => !a.done && a.start > now);
  const done = rows.filter((a) => a.done).length;
  $("add").disabled = failed;
  $("now").innerHTML =
    '<div class="eyebrow">● &nbsp; ' +
    (selected === local ? "MAINTENANT" : "JOUR SÉLECTIONNÉ") +
    "</div><h2>" +
    (failed
      ? "Agenda indisponible"
      : current
        ? esc(current.title)
        : !rows.length
          ? "Journée libre"
          : done === rows.length
            ? "Tout est terminé"
            : now === 1440
              ? "Bilan du jour"
              : now === -1
                ? "Journée à venir"
                : "Créneau libre") +
    "</h2>" +
    (current
      ? '<div class="clock">' +
        fmt(current.start) +
        " – " +
        fmt(current.start + current.duration) +
        " · " +
        (current.start + current.duration - now) +
        ' min restantes</div><button onclick="details(' +
        current.i +
        ')">Voir la tâche ↗</button>'
      : failed
        ? '<button onclick="load()">Réessayer</button>'
        : rows.length
          ? '<button onclick="document.getElementById(&quot;planning&quot;).scrollIntoView()">Voir le planning ↓</button>'
          : '<button onclick="edit()">Créer une tâche</button>');
  $("next").innerHTML = next
    ? '<button class="flex next" onclick="details(' +
      next.i +
      ')"><span class="eyebrow">Ensuite</span><span class="grow">' +
      fmt(next.start) +
      " · " +
      esc(next.title) +
      "</span>›</button>"
    : '<div class="next">' +
      (failed
        ? "Chargement interrompu"
        : now === 1440
          ? "Journée passée"
          : "Aucune autre tâche prévue") +
      "</div>";
  $("total").textContent =
    rows.length + " activité" + (rows.length === 1 ? "" : "s");
  $("progress").innerHTML = failed
    ? "—"
    : "<p>" +
      done +
      " sur " +
      rows.length +
      ' terminées</p><progress aria-label="Tâches terminées" max="' +
      (rows.length || 1) +
      '" value="' +
      done +
      '"></progress><p>' +
      rows.filter((a) => !a.done).reduce((n, a) => n + a.duration, 0) +
      " min de tâches non terminées</p>";
  $("list").innerHTML =
    rows
      .map(
        (a) =>
          '<button class="row ' +
          (a.done ? "done" : a === current ? "active" : "") +
          '" onclick="details(' +
          a.i +
          ')"><span class="time">' +
          fmt(a.start) +
          '</span><span class="symbol p">' +
          (a.done ? "✓" : "◷") +
          '</span><span class="grow"><strong>' +
          esc(a.title) +
          (a.continued ? " · suite" : "") +
          "</strong><small>" +
          (sourceFor(a)?.source || (a.locked ? "Fixe" : "Personnel")) +
          " · " +
          a.duration +
          " min · " +
          (a.done
            ? "Terminée"
            : a === current
              ? "En cours"
              : a.start < now
                ? "En retard"
                : "À venir") +
          taskHint(a) +
          "</small></span>›</button>",
      )
      .join("") ||
    (failed
      ? ""
      : '<div class="empty"><p>Rien de prévu pour cette date.</p><button class="outline" onclick="edit()">Planifier une activité</button></div>');
}
function modal(title, content) {
  box.innerHTML =
    '<div class="flex"><small class="grow">Agenda personnel</small><button class="close" aria-label="Fermer" onclick="box.close()">×</button></div><h2 id="title">' +
    esc(title) +
    "</h2>" +
    content +
    '<p role="alert" id="error"></p>';
  if (!box.open) box.showModal();
}

const $ = (id) => document.getElementById(id),
  box = $("box");
const esc = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const zone = "Africa/Casablanca",
  localTime = (instant) => moment.tz(instant, zone),
  today = () => localTime().format("YYYY-MM-DD");
const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const fmt = (n) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
let selected = today(),
  lastDay = selected,
  failed = false,
  tasks = [],
  profile = "hamza",
  busy = false;
const api = "/odata/v4/agenda/";
async function request(path, data) {
  const result = await fetch(path, {
    signal: AbortSignal.timeout(6000),
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      "X-Orkestra-Channel": "file",
      Authorization:
        "Basic " + btoa(profile === "hamza" ? "hamza:demo1" : "test:demo2"),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await result.json();
  if (!result.ok) throw Error(json.error?.message || "Service indisponible");
  return json;
}
function switchUser() {
  if (busy) return;
  profile = profile === "hamza" ? "test" : "hamza";
  $("notice").textContent = "";
  load();
}
async function collection(route) {
  let path = api + route,
    rows = [];
  while (path) {
    const result = await request(path);
    rows.push(...result.value);
    const next = result["@odata.nextLink"];
    path = next ? new URL(next, location.origin + api) : null;
    if (path && path.origin !== location.origin) throw Error();
  }
  return rows;
}
async function load() {
  if (busy) return;
  busy = true;
  $("refresh").disabled = true;
  try {
    if (
      ["4104", "4105", "4106", "4107"].includes(location.port) &&
      !(await request(api)).value.some((e) => e.name === "DayPlans")
    ) {
      location.replace("http://127.0.0.1:4108/" + location.hash);
      return;
    }
    const [activities, ...streams] = await Promise.allSettled([
      collection("Activities?$orderby=startsAt"),
      ...assistants.map((source) =>
        collection(
          "Reports?$filter=source%20eq%20'" +
            source +
            "'&$orderby=runDate%20desc,ID",
        ),
      ),
      collection("Receipts?$orderby=receivedAt desc,reportID"),
      collection("Merges"),
      collection("DayPlans"),
      collection("ImportGates"),
    ]);
    importGates = streams.pop().value ?? null;
    const plans = streams.pop();
    plansLoaded = plans.status === "fulfilled";
    dayPlans = plans.value || [];
    merges = streams.pop().value ?? null;
    const log = streams.pop();
    receiptError = log.status === "rejected";
    receipts = new Map(
      (log.value || []).map((entry) => [entry.reportID, entry]),
    );
    unavailable = assistants.filter((_, i) => streams[i].status === "rejected");
    reports = streams
      .flatMap((stream) => stream.value || [])
      .sort((a, b) => b.runDate.localeCompare(a.runDate));
    if (activities.status === "rejected") throw activities.reason;
    tasks = activities.value;
    failed = false;
    $("warning").textContent = "";
  } catch {
    importGates = null;
    plansLoaded = false;
    dayPlans = [];
    tasks = [];
    reports = [];
    failed = true;
    $("warning").textContent =
      "Impossible de lire le planning. Vérifie que le serveur SAP CAP est démarré.";
  } finally {
    $("refresh").disabled = false;
    busy = false;
    box.close();
    $("user").textContent = profile === "hamza" ? "Hamza" : "Profil de test";
    document.querySelector(".avatar").textContent =
      profile === "hamza" ? "HK" : "T";
    render();
    showList();
  }
}
async function send(action, data, day) {
  if (busy) return;
  busy = true;
  try {
    await request(api + action, data);
  } catch (e) {
    $("error").textContent = e.message;
    busy = false;
    return;
  }
  if (day) selected = day;
  busy = false;
  await load();
}
function segments(day) {
  const from = localTime(day),
    until = from.clone().add(1, "day");
  return tasks.flatMap((a, i) => {
    const s = localTime(a.startsAt),
      e = localTime(a.endsAt);
    if (s >= until || e <= from) return [];
    const start = s < from ? 0 : minutes(s.format("HH:mm")),
      end = e >= until ? 1440 : minutes(e.format("HH:mm"));
    return [{ ...a, i, start, duration: end - start, continued: s < from }];
  });
}
function selectDay(day) {
  if (day && moment.utc(day, "YYYY-MM-DD", true).isValid()) selected = day;
  render();
}
function shift(n) {
  selectDay(moment.utc(selected).add(n, "days").format("YYYY-MM-DD"));
}
$("picker").onchange = (e) => selectDay(e.target.value);
const label = (d, opts) =>
  d.toDate().toLocaleDateString("fr-FR", { ...opts, timeZone: "UTC" });
function week() {
  const first = moment.utc(selected).startOf("isoWeek"),
    last = first.clone().add(6, "days");
  $("range").textContent =
    label(first, { day: "numeric", month: "short" }) +
    " – " +
    label(last, { day: "numeric", month: "short", year: "numeric" });
  $("week").replaceChildren();
  for (let n = 0; n < 7; n++) {
    const d = first.clone().add(n, "days"),
      day = d.format("YYYY-MM-DD"),
      rows = segments(day);
    const button = document.createElement("button");
    button.setAttribute("aria-pressed", day === selected);
    if (day === today()) button.setAttribute("aria-current", "date");
    button.title =
      rows.map((a) => fmt(a.start) + " " + a.title).join("\n") ||
      "Journée libre";
    button.innerHTML =
      "<span>" +
      label(d, { weekday: "short" }) +
      "</span><b>" +
      d.date() +
      "</b><span>" +
      (rows.length || "–") +
      "</span>" +
      (rows[0] ? "<i>" + esc(rows[0].title) + "</i>" : "");
    button.onclick = () => selectDay(day);
    $("week").append(button);
  }
}
function values(a) {
  const s = localTime(a.startsAt);
  return {
    ID: a.ID,
    revision: a.revision,
    title: a.title,
    day: s.format("YYYY-MM-DD"),
    time: s.format("HH:mm"),
    duration: localTime(a.endsAt).diff(s, "minutes"),
    priority: a.priority ?? 2,
    dueAt: a.dueAt || null,
    done: a.done,
    locked: a.locked,
  };
}
function details(i) {
  const a = tasks[i],
    v = values(a);
  modal(
    a.title,
    "<p>" +
      localTime(a.startsAt).format("DD/MM HH:mm") +
      " – " +
      localTime(a.endsAt).format("DD/MM HH:mm") +
      " · " +
      v.duration +
      " min" +
      taskHint(a) +
      ' </p><div class="flex"><button class="primary" id="done">' +
      (a.done ? "Rouvrir" : "Terminer") +
      '</button><button class="outline" id="modify">' +
      (a.locked ? "Déverrouiller" : "Modifier") +
      "</button>" +
      (a.locked
        ? ""
        : '<button class="danger" id="remove">Supprimer</button>') +
      "</div>",
  );
  $("done").onclick = () => send("save", { ...v, done: !a.done });
  const origin = sourceFor(a);
  if (origin) {
    const link = document.createElement("button");
    link.className = "link";
    link.id = "origin";
    link.textContent =
      "Rapport " +
      origin.source +
      (origin.simulation ? " · Simulation" : "") +
      " ↗";
    link.onclick = () => review(origin);
    box.append(link);
  }
  $("modify").onclick = () =>
    a.locked ? send("save", { ...v, locked: false }) : edit(i);
  if (!a.locked)
    $("remove").onclick = () => {
      modal(
        "Supprimer cette activité ?",
        "<p>" +
          esc(a.title) +
          '</p><button class="outline" onclick="box.close()">Annuler</button> <button class="danger" id="confirm">Confirmer la suppression</button>',
      );
      $("confirm").onclick = () =>
        send("remove", { ID: a.ID, revision: a.revision });
    };
}
function edit(i = -1, report = null) {
  if (busy || failed) return;
  const a =
    i < 0
      ? {
          title: "",
          day: selected,
          time: selected === today() ? localTime().format("HH:mm") : "09:00",
          duration: 30,
          done: false,
          locked: false,
        }
      : values(tasks[i]);
  modal(
    i < 0 ? "Nouvelle tâche" : "Modifier la tâche",
    '<form id="form"><label>Intitulé<input id="name" maxlength="90" required></label><label>Date<input type="date" id="date" min="1000-01-01" max="9999-12-31" required></label><label>Début<input id="start" type="time" required></label><label>Durée en minutes<input type="number" id="duration" min="1" max="1440" required></label><div class="limits"><label>Priorité<select id="importance"><option value="1">Haute</option><option value="2">Normale</option><option value="3">Basse</option></select></label><label>Échéance facultative (Casablanca)<input id="deadline" type="datetime-local"></label></div><label><input type="checkbox" id="lock"> Rendez-vous fixe</label><button class="primary">Enregistrer</button></form>',
  );
  if (report) {
    Object.assign(a, {
      reportID: report.ID,
      title: report.suggestion,
      duration: report.duration,
    });
    $("title").textContent = "Planifier · " + report.source;
    $("form").querySelector("button").textContent = "Confirmer et planifier";
  }
  $("name").value = a.title;
  $("name").focus();
  $("date").value = a.day;
  $("start").value = a.time;
  $("duration").value = a.duration;
  $("importance").value = a.priority || 2;
  $("deadline").value = a.dueAt
    ? localTime(a.dueAt).format("YYYY-MM-DDTHH:mm")
    : "";
  $("lock").checked = a.locked;
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    const day = $("date").value;
    const raw = $("deadline").value;
    const limit = moment.tz(raw, "YYYY-MM-DDTHH:mm", true, zone);
    if (raw && (!limit.isValid() || limit.format("YYYY-MM-DDTHH:mm") !== raw)) {
      $("error").textContent = "Heure d’échéance invalide à Casablanca.";
      return;
    }
    await send(
      "save",
      {
        ...a,
        title: $("name").value.trim(),
        day,
        time: $("start").value,
        duration: +$("duration").value,
        priority: +$("importance").value,
        dueAt: raw ? limit.toISOString() : null,
        locked: $("lock").checked,
      },
      day,
    );
    if (report && !box.open && !failed) showReports(false);
  };
}
function backup() {
  if (failed) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(tasks, null, 2)], { type: "application/json" }),
  );
  a.download = "Orkestra-" + today() + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
if (location.hash === "#assistants") openSources();
if (location.hash === "#rapports") showReports(true);
load();
setInterval(() => {
  if (box.open || busy) return;
  const d = today();
  if (selected === lastDay) selected = d;
  lastDay = d;
  render();
}, 30000);
