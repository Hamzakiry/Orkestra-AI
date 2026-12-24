const cds = require("@sap/cds");
const moment = require("moment-timezone");
const zone = "Africa/Casablanca";

module.exports = cds.service.impl(function () {
  const table = "orkestra.Activities";
  const reports = require("./reports")(this);
  require("./planner")(this);
  async function existing(req) {
    const { ID, revision } = req.data;
    const item = await SELECT.one.from(table).where({ ID, owner: req.user.id });
    if (!item) req.reject(404, "Activité introuvable.");
    if (item.revision !== revision)
      req.reject(409, "Cette activité a changé. Recharge la journée.");
    return item;
  }
  this.on("remove", async (req) => {
    const old = await existing(req);
    if (old.locked)
      req.reject(409, "Déverrouille ce rendez-vous avant de le supprimer.");
    await DELETE.from(table).where({ ID: old.ID, owner: req.user.id });
    await UPDATE("orkestra.Reports")
      .set({ activityID: null, decision: "pending" })
      .where({ activityID: old.ID, owner: req.user.id });
    return true;
  });
  this.on("save", async (req) => {
    const { ID, day, time, duration, locked, done } = req.data;
    const title = req.data.title?.trim();
    const start = moment.tz(day + " " + time, "YYYY-MM-DD HH:mm", true, zone);
    if (
      !title ||
      title.length > 90 ||
      !Number.isInteger(duration) ||
      duration < 1 ||
      duration > 1440 ||
      !start.isValid() ||
      start.format("YYYY-MM-DD HH:mm") !== day + " " + time ||
      typeof locked !== "boolean" ||
      typeof done !== "boolean"
    )
      req.reject(400, "Vérifie le titre, la date, l’heure et la durée.");
    const startsAt = start.toISOString(),
      endsAt = start.clone().add(duration, "minutes").toISOString();
    const owner = req.user.id;
    const { reportID } = req.data;
    if (reportID && ID)
      req.reject(400, "Une proposition doit créer une nouvelle tâche.");
    const old = ID ? await existing(req) : null;
    if (
      old?.locked &&
      (+new Date(old.startsAt) !== +start ||
        +new Date(old.endsAt) !== Date.parse(endsAt))
    )
      req.reject(
        409,
        "Déverrouille le rendez-vous avant de modifier son horaire.",
      );
    // Les bornes strictes permettent deux activités consécutives.
    const filter = {
      owner,
      startsAt: { "<": endsAt },
      endsAt: { ">": startsAt },
    };
    if (ID) filter.ID = { "!=": ID };
    const clash = await SELECT.one.from(table).where(filter);
    if (clash) req.reject(409, "Créneau occupé par « " + clash.title + " ».");
    const priority = req.data.priority ?? old?.priority ?? 2;
    if (![1, 2, 3].includes(priority)) req.reject(400, "Priorité invalide.");
    const raw = req.data.dueAt === undefined ? old?.dueAt : req.data.dueAt;
    let dueAt = null;
    if (raw != null && raw !== "") {
      const limit = moment.parseZone(raw, moment.ISO_8601, true);
      if (!limit.isValid() || !raw.endsWith("Z") || +limit < Date.parse(endsAt))
        req.reject(
          400,
          "L’échéance doit être égale ou postérieure à la fin de la tâche.",
        );
      dueAt = limit.toISOString();
    }
    const row = {
      priority,
      dueAt,
      title,
      startsAt,
      endsAt,
      locked,
      done,
      revision: (old?.revision || 0) + 1,
    };
    if (old) {
      await UPDATE(table).set(row).where({ owner, ID });
      return ID;
    }
    const id = cds.utils.uuid();
    if (reportID) await reports.decide(req, "planned", id);
    await INSERT.into(table).entries({ ...row, ID: id, owner });
    return id;
  });
});
