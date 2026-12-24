// Export explicite d'un bilan de travail. N'ouvre ni conversation ni dépôt.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
async function execute(args, port = 4108) {
  const [mode, value, title, duration] = args;
  const base = "http://127.0.0.1:" + port + "/odata/v4/agenda/";
  async function call(route, body) {
    const response = await fetch(base + route, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        "X-Orkestra-Channel": "codex-local",
        Authorization:
          "Basic " + Buffer.from("codex:local-import").toString("base64"),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    if (!response.ok)
      throw Error(
        response.status + " · " + (data.error?.message || "Erreur du service"),
      );
    return data.value;
  }
  // A submission always persists a retryable local copy before attempting delivery.
  if (mode === "submit") {
    const { file } = await execute(["export", ...args.slice(1)], port);
    try {
      return { file, ...(await execute(["send", file], port)) };
    } catch (err) {
      throw Error(
        err.message + " · Reprendre avec npm run codex -- send " + file,
      );
    }
  }
  if (mode === "check") {
    if (!value || !/^[-A-Za-z0-9_.]{1,100}$/.test(value))
      throw Error("Identifiant Codex requis.");
    return {
      runId: value,
      decision: await call("codexStatus", { runId: value }),
    };
  }
  if (mode === "status") {
    return {
      accessible: true,
      hasReport: (await call("codexStatus", {})) !== "missing",
    };
  }
  if (mode === "export") {
    if (
      !value?.trim() ||
      value.length > 1500 ||
      (title !== undefined &&
        (!title.trim() ||
          title.length > 90 ||
          !Number.isInteger(+duration) ||
          +duration < 1 ||
          +duration > 1440))
    )
      throw Error("Vérifie le résumé et la suggestion.");
    const report = {
      source: "Codex",
      runId: "codex-" + randomUUID(),
      date: new Date().toISOString(),
      state: "success",
      summary: value.trim(),
      simulation: false,
    };
    if (title) report.suggestion = { title: title.trim(), duration: +duration };
    fs.mkdirSync("exports", { recursive: true });
    const file = path.join("exports", report.runId + ".json");
    fs.writeFileSync(file, JSON.stringify(report, null, 2), { flag: "wx" });
    return { file };
  }
  if (mode !== "send" || !value)
    throw Error(
      'Utilisation : status | check runId | submit "résumé" ["action" minutes] | export "résumé" ["action" minutes] | send fichier.json',
    );
  const report = JSON.parse(
    fs.readFileSync(value, "utf8").replace(/^\uFEFF/, ""),
  );
  if (
    report.source !== "Codex" ||
    !/^[-A-Za-z0-9_.]{1,100}$/.test(report.runId)
  )
    throw Error("Fichier Codex attendu.");
  const { source, runId, date, state, summary, simulation, suggestion } =
    report;
  const payload = JSON.stringify({
    source,
    runId,
    date,
    state,
    summary,
    simulation,
    suggestion: suggestion
      ? { title: suggestion.title, duration: suggestion.duration }
      : undefined,
  });
  const count = await call("importReports", { payload });
  const decision = await call("codexStatus", { runId });
  if (decision === "missing" || ![0, 1].includes(count))
    throw Error("Dépôt non confirmé. Conserve le fichier.");
  return { runId, created: count, decision };
}
module.exports = execute;
if (require.main === module)
  execute(process.argv.slice(2), Number(process.env.PORT || 4108))
    .then(console.log)
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
