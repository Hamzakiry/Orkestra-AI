const cds = require("@sap/cds");
const moment = require("moment-timezone");
const table = "orkestra.Reports";
function parse(req, input, index) {
  const fail = (msg) => req.reject(400, "Rapport " + (index + 1) + " · " + msg);
  const text = (value, n) =>
    typeof value === "string" && value.trim().length > 0 && value.length <= n;
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail("Objet JSON attendu.");
  const { source, runId, date, state, summary, simulation, suggestion } = input;
  if (!["Muse", "Codex"].includes(source))
    fail("Source attendue : Muse ou Codex.");
  if (!text(runId, 100))
    fail("Identifiant de lancement manquant ou trop long.");
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.test(
      date,
    ) ||
    !moment.parseZone(date, moment.ISO_8601, true).isValid()
  )
    fail("Date invalide. Exemple attendu : 2027-01-04T08:30:00Z.");
  if (!["success", "partial", "error"].includes(state))
    fail("État attendu : success, partial ou error.");
  if (!text(summary, 1500)) fail("Résumé obligatoire de 1 à 1 500 caractères.");
  if (typeof simulation !== "boolean")
    fail("Précise simulation avec true ou false.");
  if (
    suggestion != null &&
    (!text(suggestion.title, 90) ||
      !Number.isInteger(suggestion.duration) ||
      suggestion.duration < 1 ||
      suggestion.duration > 1440)
  )
    fail("La suggestion exige un titre et une durée de 1 à 1 440 minutes.");
  return {
    source,
    runId: runId.trim(),
    runDate: new Date(date).toISOString(),
    state,
    summary: summary.trim(),
    simulation,
    suggestion: suggestion?.title.trim() ?? null,
    duration: suggestion?.duration ?? null,
  };
}
module.exports = function register(service) {
  const gates = "orkestra.ImportGates";
  const localCodex = (req) =>
    cds.env.requires.auth.kind === "basic" &&
    req.user.id === "codex" &&
    req.user.is("CodexImport");
  async function checkGate(req, owner, source) {
    const gate = await SELECT.one.from(gates).where({ owner, source });
    if (gate?.blocked) req.reject(403, "Import suspendu pour " + source + ".");
  }
  service.on("setImport", async (req) => {
    const { source, blocked } = req.data;
    if (!["Muse", "Codex"].includes(source) || typeof blocked !== "boolean")
      req.reject(400, "Source ou état invalide.");
    await UPSERT.into(gates).entries({
      owner: req.user.id,
      source,
      blocked,
      changedAt: new Date().toISOString(),
    });
    return true;
  });
  service.on("codexStatus", async (req) => {
    if (!localCodex(req)) req.reject(403);
    await checkGate(req, "hamza", "Codex");
    const where = { owner: "hamza", source: "Codex" };
    if (req.data.runId) where.runId = req.data.runId;
    const row = await SELECT.one.from(table).columns("decision").where(where);
    return row?.decision || "missing";
  });
  service.on("importReports", async (req) => {
    let list;
    try {
      list = JSON.parse(req.data.payload);
    } catch {
      req.reject(400, "Le fichier JSON est illisible.");
    }
    if (!Array.isArray(list)) list = [list];
    if (!list.length || list.length > 20)
      req.reject(400, "Choisis entre 1 et 20 rapports.");
    const rows = list.map((r, i) => parse(req, r, i));
    let owner = req.user.id;
    if (localCodex(req)) {
      if (rows.length !== 1 || rows[0].source !== "Codex")
        req.reject(403, "Rapport Codex attendu.");
      owner = "hamza";
    } else if (!req.user.is("AgendaUser")) {
      owner =
        cds.env.requires.auth.kind === "basic" && owner === "pilot"
          ? "hamza"
          : process.env.ORK_PILOT_OWNER;
      if (
        !owner ||
        !req.user.is("ReportImport") ||
        rows.length !== 1 ||
        rows.some((r) => r.source !== "Muse" || !r.simulation)
      )
        req.reject(403, "Pilote réservé aux simulations Muse.");
    }
    for (const source of new Set(rows.map((r) => r.source)))
      await checkGate(req, owner, source);
    let created = 0;
    for (const data of rows) {
      const { source, runId } = data;
      const old = await SELECT.one.from(table).where({ owner, source, runId });
      if (old) {
        if (Object.keys(data).some((k) => data[k] !== old[k]))
          req.reject(
            409,
            "Cet identifiant existe déjà avec un contenu différent. Vérifie le fichier.",
          );
        continue;
      }
      const reportID = cds.utils.uuid();
      await INSERT.into(table).entries({
        ...data,
        ID: reportID,
        owner,
        decision: data.suggestion ? "pending" : "none",
      });
      // Canal déclaré à titre informatif. Seul CAP fournit l'heure de réception.
      const via = req.headers?.["x-orkestra-channel"];
      const channel =
        via === "daily-local" ? "daily-local" : via === "file"
          ? "file"
          : via === "codex-local" && source === "Codex"
            ? "codex-local"
            : "odata";
      await INSERT.into("orkestra.Receipts").entries({
        reportID,
        owner,
        channel,
        receivedAt: new Date().toISOString(),
      });
      created++;
    }
    return created;
  });
  async function decide(req, decision, activityID = null) {
    const ID = req.data.reportID;
    if (!ID) req.reject(400, "Sélectionne un rapport.");
    const n = await UPDATE(table)
      .set({ decision, activityID })
      .where({ ID, owner: req.user.id, decision: "pending" });
    if (!n)
      req.reject(
        409,
        "Proposition indisponible ou déjà traitée. Actualise le planning.",
      );
  }
  service.on("decline", async (req) => {
    await decide(req, "declined");
    return true;
  });
  service.on("merge", async (req) => {
    const { primaryID, secondaryID } = req.data,
      owner = req.user.id;
    if (!primaryID || !secondaryID || primaryID === secondaryID)
      req.reject(400, "Deux propositions distinctes sont nécessaires.");
    const ids = [primaryID, secondaryID];
    const rows = await SELECT.from(table).where({
      ID: { in: ids },
      owner,
      decision: "pending",
    });
    const links = await SELECT.from("orkestra.Merges").where({ owner });
    if (
      rows.length !== 2 ||
      require("../app/brief").similarity(...rows) < 0.75 ||
      links.some(
        (m) => ids.includes(m.primaryID) || ids.includes(m.secondaryID),
      )
    )
      req.reject(409, "Ces propositions ne peuvent plus être fusionnées.");
    const n = await UPDATE(table)
      .set({ decision: "merged" })
      .where({ owner, ID: secondaryID, decision: "pending" });
    if (!n) req.reject(409, "Actualise les rapports.");
    await INSERT.into("orkestra.Merges").entries({
      owner,
      primaryID,
      secondaryID,
    });
    return true;
  });
  return { decide };
};
