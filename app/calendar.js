let monthly = false;
function taskHint(a) {
  const priority =
    a.priority === 1
      ? " · Priorité haute"
      : a.priority === 3
        ? " · Priorité basse"
        : "";
  if (!a.dueAt) return priority;
  const due = localTime(a.dueAt);
  return (
    priority +
    (!a.done && due < localTime()
      ? " · Échéance dépassée le "
      : " · Échéance le ") +
    due.format("DD/MM/YYYY à HH:mm")
  );
}
function calendarMode(value) {
  monthly = value;
  render();
}
function moveCalendar(n) {
  if (!monthly) return shift(n * 7);
  selectDay(moment.utc(selected).add(n, "months").format("YYYY-MM-DD"));
}
function drawCalendar() {
  const focus = document.activeElement?.dataset?.day;
  $("byWeek").setAttribute("aria-pressed", !monthly);
  $("byMonth").setAttribute("aria-pressed", monthly);
  $("calPrev").setAttribute(
    "aria-label",
    monthly ? "Mois précédent" : "Semaine précédente",
  );
  $("calNext").setAttribute(
    "aria-label",
    monthly ? "Mois suivant" : "Semaine suivante",
  );
  const grid = $("month");
  grid.hidden = !monthly;
  $("week").hidden = monthly;
  const date = moment.utc(selected),
    start = date.clone().startOf(monthly ? "month" : "isoWeek"),
    end = start.clone().add(1, monthly ? "months" : "weeks");
  const open = tasks.filter(
    (a) =>
      !a.done &&
      Date.parse(a.startsAt) < +localTime(end.format("YYYY-MM-DD")) &&
      Date.parse(a.endsAt) > +localTime(start.format("YYYY-MM-DD")),
  );
  const high = open.filter((a) => a.priority === 1).length;
  $("calendarCounts").textContent = failed
    ? ""
    : open.length +
      " à faire" +
      (high ? " · " + high + " en priorité haute" : "");
  if (!monthly) {
    week();
    [...$("week").children].forEach(
      (b, i) =>
        (b.dataset.day = start.clone().add(i, "days").format("YYYY-MM-DD")),
    );
  } else {
    $("range").textContent = label(date, { month: "long", year: "numeric" });
    grid.innerHTML = ["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"]
      .map((s) => "<span>" + s + "</span>")
      .join("");
    const first = start.clone().startOf("isoWeek"),
      last = end.clone().subtract(1, "day").endOf("isoWeek");
    const buckets = new Map();
    for (const a of tasks) {
      let k = localTime(a.startsAt).format("YYYY-MM-DD");
      const stop = localTime(a.endsAt).subtract(1, "ms").format("YYYY-MM-DD");
      while (k <= stop) {
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(a);
        k = moment.utc(k).add(1, "day").format("YYYY-MM-DD");
        if (k.length !== 10) break;
      }
    }
    for (let d = first; d <= last; d.add(1, "day")) {
      const key = d.format("YYYY-MM-DD"),
        items = buckets.get(key) || [],
        b = document.createElement("button");
      b.dataset.day = key;
      b.className = d.month() === date.month() ? "" : "outside";
      b.setAttribute("aria-pressed", key === selected);
      if (key === today()) b.setAttribute("aria-current", "date");
      const urgent = items.some((a) => !a.done && a.priority === 1);
      const count = items.length;
      b.title = items.map((a) => a.title + taskHint(a)).join("\n");
      b.setAttribute(
        "aria-label",
        label(d, { dateStyle: "full" }) +
          ", " +
          count +
          " activité" +
          (count === 1 ? "" : "s") +
          (urgent ? ", priorité haute" : ""),
      );
      b.innerHTML =
        "<b>" +
        d.date() +
        "</b>" +
        (count
          ? '<small class="' +
            (urgent ? "hot" : "") +
            '">' +
            (urgent ? "! " : "") +
            count +
            "</small>"
          : "");
      b.onclick = () => selectDay(key);
      grid.append(b);
    }
  }
  const panel = $("dayFocus");
  panel.replaceChildren();
  const rows = segments(selected);
  if (monthly || rows.some((a) => a.dueAt || a.priority === 1)) {
    const h = document.createElement("strong");
    h.textContent =
      label(date, { weekday: "long", day: "numeric", month: "long" }) +
      (failed ? " · indisponible" : rows.length ? "" : " · libre");
    panel.append(h);
    for (const row of rows) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent =
        fmt(row.start) +
        "   " +
        row.title +
        (row.done ? " · Terminée" : taskHint(row));
      b.onclick = () => details(row.i);
      panel.append(b);
    }
  }
  if (focus)
    document
      .querySelector('[data-day="' + selected + '"]:not([hidden] *)')
      ?.focus({ preventScroll: true });
}
document.getElementById("pasteReport").onclick = () => {
  modal(
    "Importer un rapport",
    '<label>JSON de Muse ou Codex<textarea id="pasteText" rows="6" placeholder="Colle ici le JSON ou le corps OData"></textarea></label><div id="previewReport" role="status"></div><button class="primary" id="acceptReport" disabled>Confirmer l’import</button>',
  );
  const input = $("pasteText"),
    ok = $("acceptReport");
  let data;
  input.oninput = () => {
    ok.disabled = true;
    $("error").textContent = "";
    try {
      const value = JSON.parse(input.value);
      data =
        typeof value?.payload === "string" ? JSON.parse(value.payload) : value;
      if (
        !["Muse", "Codex"].includes(data?.source) ||
        typeof data.summary !== "string" ||
        typeof data.simulation !== "boolean" ||
        !data.runId
      )
        throw Error();
      $("previewReport").textContent = [
        data.source,
        data.simulation ? "Simulation" : "Hors simulation",
        data.runId,
        data.summary,
        data.suggestion?.title,
      ]
        .filter(Boolean)
        .join(" · ");
      ok.disabled = false;
    } catch {
      $("previewReport").textContent = input.value
        ? "Un seul rapport Muse ou Codex au format JSON est attendu."
        : "";
    }
  };
  ok.onclick = () => importBatch([new Blob([JSON.stringify(data)])]);
  input.focus();
};
