function drawWork() {
  const panel = $("myWork");
  panel.hidden = failed || selected !== today();
  if (panel.hidden) {
    panel.replaceChildren();
    return;
  }
  const now = localTime(),
    end = now.clone().add(1, "day").startOf("day");
  const late = (a) =>
    localTime(a.endsAt) <= now || (a.dueAt && localTime(a.dueAt) < now);
  const list = tasks
    .filter((a) => !a.done && (localTime(a.startsAt) < end || late(a)))
    .sort(
      (a, b) =>
        Number(!!late(b)) - Number(!!late(a)) ||
        a.priority - b.priority ||
        a.startsAt.localeCompare(b.startsAt),
    );
  const pending = reports.filter(
    (r) => (!r.simulation || profile === "test") && r.decision === "pending",
  );
  const focus = document.activeElement?.dataset.work;
  panel.replaceChildren();
  function add(parent, tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    parent.append(el);
    return el;
  }
  function group(title, total, cls) {
    const section = add(panel, "section", cls);
    const h = add(section, "h2", "", title);
    add(h, "span", "workCount", String(total));
    return section;
  }
  const work = group("À faire", list.length, "workList");
  const inbox = group("Suggestions à valider", pending.length, "workInbox");
  if (!list.length)
    add(work, "p", "", "Aucune tâche en attente pour aujourd’hui.");
  if (!pending.length) add(inbox, "p", "", "Aucune nouvelle proposition.");
  for (const a of list) {
    const start = localTime(a.startsAt);
    const row = add(work, "button", "workItem");
    row.dataset.work = a.ID;
    row.onclick = () => details(tasks.indexOf(a));
    const time = start.format(
      start.isSame(now, "day") ? "HH:mm" : "DD/MM HH:mm",
    );
    add(row, "span", "workTime", time);
    const name = add(row, "span", "workName", a.title);
    if (a.dueAt)
      add(
        name,
        "small",
        "",
        "Échéance le " + localTime(a.dueAt).format("DD/MM à HH:mm"),
      );
    const badge = late(a)
      ? "En retard"
      : a.priority === 1
        ? "Haute"
        : a.locked
          ? "Fixe"
          : a.priority === 3
            ? "Basse"
            : "Normale";
    add(
      row,
      "span",
      "workTag " + (late(a) ? "over" : a.priority === 1 ? "high" : ""),
      badge,
    );
    row.setAttribute(
      "aria-label",
      time + " " + a.title + taskHint(a) + " " + badge,
    );
  }
  for (const r of pending) {
    const row = add(inbox, "button", "workProposal");
    row.dataset.work = r.ID;
    row.onclick = () => review(r);
    const info = add(row, "span", "workMeta");
    add(info, "strong", "", r.source);
    if (r.simulation) add(info, "span", "", "Simulation");
    add(info, "span", "workMinutes", r.duration + " min");
    add(row, "span", "workTitle", r.suggestion);
  }
  if (profile === "hamza")
    add(
      inbox,
      "small",
      "workStatus",
      assistants
        .map(
          (s) =>
            s +
            " · " +
            (unavailable.includes(s)
              ? "indisponible"
              : importGates?.some((g) => g.source === s && g.blocked)
                ? "en pause"
                : reports.some(
                      (r) =>
                        r.source === s &&
                        !r.simulation &&
                        localTime(r.runDate).isSame(now, "day"),
                    )
                  ? "reçu aujourd’hui"
                  : "aucun bilan du jour"),
        )
        .join("   |   "),
    );
  if (focus)
    Array.from(panel.querySelectorAll("button"))
      .find((b) => b.dataset.work === focus)
      ?.focus({ preventScroll: true });
}
let checking = false;
async function checkWork() {
  if (checking || document.hidden || busy || box.open) return;
  const before = profile;
  checking = true;
  try {
    const recent = await request(
      api + "Receipts?$orderby=receivedAt desc&$top=3",
    );
    if (
      before === profile &&
      !busy &&
      !box.open &&
      recent.value.some((r) => !receipts.has(r.reportID))
    )
      await load();
  } catch {
    $("warning").textContent =
      "Actualisation interrompue. Vérifie le serveur local.";
  } finally {
    checking = false;
  }
}
document.addEventListener("visibilitychange", checkWork);
setInterval(checkWork, 30000);
