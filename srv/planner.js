const cds = require("@sap/cds");
const moment = require("moment-timezone");
const days = "orkestra.DayPlans",
  activities = "orkestra.Activities",
  reports = "orkestra.Reports";
const zone = "Africa/Casablanca";
function schedule(input, existing, pending, now = Date.now()) {
  const { day, from, to, pauses, items } = input;
  const at = (time) => {
    const str = day + " " + time;
    const m = moment.tz(str, "YYYY-MM-DD HH:mm", true, zone);
    if (!m.isValid() || m.format("YYYY-MM-DD HH:mm") !== str)
      throw Error("Date ou heure invalide.");
    return +m;
  };
  const begin = at(from),
    end = at(to);
  if (begin >= end) throw Error("La fin doit suivre le début de la journée.");
  if (
    !Array.isArray(pauses) ||
    pauses.length > 10 ||
    !Array.isArray(items) ||
    items.length > 60
  )
    throw Error("Maximum 10 pauses et 60 tâches.");
  const breaks = pauses
    .map((p) => [at(p.from), at(p.to)])
    .sort((a, b) => a[0] - b[0]);
  breaks.forEach(([s, e], i) => {
    if (s < begin || e > end || s >= e || (i && breaks[i - 1][1] > s))
      throw Error("Vérifie les horaires et les chevauchements des pauses.");
  });
  const before = existing
    .filter((r) => Date.parse(r.startsAt) < end && Date.parse(r.endsAt) > begin)
    .map(({ ID, title, startsAt, endsAt, locked }) => ({
      ID,
      title,
      startsAt,
      endsAt,
      locked,
    }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const occupied = breaks.concat(
    before.map((r) => [Date.parse(r.startsAt), Date.parse(r.endsAt)]),
  );
  const seen = new Set();
  const sorted = items
    .map((i) => {
      const report = i.reportID && pending.find((r) => r.ID === i.reportID);
      if (i.reportID && (!report || seen.has(i.reportID)))
        throw Error(
          "Suggestion indisponible ou en double. Actualise les rapports.",
        );
      if (report) seen.add(i.reportID);
      const title = report ? report.suggestion : i.title?.trim(),
        duration = report ? report.duration : i.duration;
      if (
        !title ||
        title.length > 90 ||
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 1440 ||
        ![1, 2, 3].includes(i.priority)
      )
        throw Error("Vérifie le titre, la durée et la priorité.");
      return {
        title,
        duration,
        reportID: report?.ID || null,
        source: report?.source || null,
        simulation: !!report?.simulation,
        priority: i.priority,
        due: i.due || "",
        limit: i.due ? at(i.due) : end,
      };
    })
    .sort((a, b) => a.limit - b.limit || a.priority - b.priority);
  const added = [],
    skipped = [];
  for (const { limit, ...item } of sorted) {
    let s = Math.max(begin, Math.ceil(now / 60000) * 60000);
    const ms = item.duration * 60000;
    for (const [a, b] of occupied.sort((a, b) => a[0] - b[0])) {
      if (s + ms <= a) break;
      s = Math.max(s, b);
    }
    if (s + ms > Math.min(end, limit)) {
      skipped.push({
        ...item,
        reason:
          limit <= now
            ? "Échéance passée"
            : end <= now
              ? "Journée terminée"
              : item.duration * 60000 > end - begin
                ? "Durée supérieure à la plage de travail"
                : item.due
                  ? "Aucun créneau continu avant l’échéance"
                  : "Temps libre insuffisant en continu",
      });
      continue;
    }
    occupied.push([s, s + ms]);
    added.push({
      ...item,
      startsAt: new Date(s).toISOString(),
      endsAt: new Date(s + ms).toISOString(),
    });
  }
  added.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { before, added, skipped };
}
module.exports = (service) => {
  async function run(req, commit) {
    const owner = req.user.id;
    let input;
    try {
      input = JSON.parse(req.data.payload);
    } catch {}
    if (
      !input ||
      typeof input.day !== "string" ||
      !/^\d{4}-\d\d-\d\d$/.test(input.day)
    )
      req.reject(400, "Date incorrecte.");
    const key = { owner, dayKey: input.day };
    const old = await SELECT.one.from(days).where(key);
    if ((old?.revision || 0) !== input.revision)
      req.reject(409, "La journée a changé. Rouvre le planning.");
    const existing = await SELECT.from(activities).where({ owner });
    const pending = await SELECT.from(reports).where({
      owner,
      decision: "pending",
    });
    let plan;
    try {
      plan = schedule(input, existing, pending);
    } catch (e) {
      req.reject(400, e.message);
    }
    const preview = JSON.stringify({ input, plan });
    if (!commit) return preview;
    if (preview !== req.data.preview)
      req.reject(409, "Le planning a changé. Recalcule la proposition.");
    const created = [];
    for (const item of plan.added) {
      const { title, startsAt, endsAt, reportID } = item,
        ID = cds.utils.uuid();
      if (reportID) {
        const n = await UPDATE(reports)
          .set({ activityID: ID, decision: "planned" })
          .where({ ID: reportID, owner, decision: "pending" });
        if (!n) req.reject(409, "Suggestion déjà traitée.");
      }
      await INSERT.into(activities).entries({
        ID,
        owner,
        title,
        startsAt,
        endsAt,
        priority: item.priority,
        dueAt: item.due
          ? moment
              .tz(input.day + " " + item.due, "YYYY-MM-DD HH:mm", true, zone)
              .toISOString()
          : null,
        revision: 1,
        done: false,
        locked: false,
      });
      created.push({ ID, reportID });
    }
    const settings = JSON.stringify({
      from: input.from,
      to: input.to,
      pauses: input.pauses,
      items: plan.skipped,
    });
    const record = {
      canUndo: true,
      settings,
      revision: input.revision + 1,
      undoData: JSON.stringify({ created, previous: old?.settings || null }),
    };
    if (old) {
      if (
        !(await UPDATE(days)
          .set(record)
          .where({ ...key, revision: input.revision }))
      )
        req.reject(409, "Journée modifiée.");
    } else await INSERT.into(days).entries({ ...key, ...record });
    return true;
  }
  service.on("propose", (req) => run(req, false));
  service.on("approvePlan", (req) => run(req, true));
  service.on("undoPlan", async (req) => {
    const { dayKey, revision } = req.data,
      owner = req.user.id;
    if (!dayKey || !Number.isInteger(revision))
      req.reject(400, "Journée et version requises.");
    const key = { owner, dayKey, revision };
    const row = await SELECT.one.from(days).where(key);
    if (!row?.undoData) req.reject(409, "Aucune proposition à annuler.");
    const { created, previous } = JSON.parse(row.undoData);
    for (const { ID, reportID } of created) {
      if (
        !(await DELETE.from(activities).where({
          owner,
          ID,
          revision: 1,
          locked: false,
        }))
      )
        req.reject(
          409,
          "Une tâche a été modifiée. Annulation impossible sans perdre tes changements.",
        );
      if (
        reportID &&
        !(await UPDATE(reports)
          .set({ decision: "pending", activityID: null })
          .where({ owner, ID: reportID, activityID: ID, decision: "planned" }))
      )
        req.reject(409, "Rapport modifié.");
    }
    if (
      !(await UPDATE(days)
        .set({
          settings: previous || "{}",
          canUndo: false,
          undoData: null,
          revision: revision + 1,
        })
        .where(key))
    )
      req.reject(409, "Journée modifiée.");
    return true;
  });
};
module.exports.schedule = schedule;
