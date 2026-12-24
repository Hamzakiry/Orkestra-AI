const moment = require("moment-timezone");
async function daily(
  [source, summary, title, duration, state = "success"],
  port = 4108,
) {
  const day = moment.tz("Africa/Casablanca").format("YYYY-MM-DD");
  const api = "http://127.0.0.1:" + Number(port) + "/odata/v4/agenda/";
  async function call(path, body) {
    const auth =
      body && source === "Codex" ? "codex:local-import" : "hamza:demo1";
    const res = await fetch(api + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      headers: {
        Authorization: "Basic " + Buffer.from(auth).toString("base64"),
        "Content-Type": "application/json",
        "X-Orkestra-Channel": "daily-local",
      },
      body: body && JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok)
      throw Error(res.status + " " + (data.error?.message || "Accès refusé"));
    return data.value;
  }
  const paused = (await call("ImportGates"))
    .filter((g) => g.blocked)
    .map((g) => g.source);
  const key = (s) => "daily-" + s.toLowerCase() + "-" + day;
  const lookup = async (s) =>
    (
      await call(
        "Reports?$filter=source eq '" +
          s +
          "' and runId eq '" +
          key(s) +
          "'&$select=ID,decision",
      )
    )[0];
  if (source === "status") {
    const end = moment.tz(day, "Africa/Casablanca").add(1, "day").toISOString();
    return {
      day,
      paused,
      Codex: await lookup("Codex"),
      Muse: await lookup("Muse"),
      tasks: await call(
        "Activities?$filter=done eq false and startsAt lt " +
          end +
          "&$select=title,startsAt,endsAt,priority,dueAt&$orderby=startsAt",
      ),
      pending: await call(
        "Reports?$filter=simulation eq false and decision eq 'pending'&$select=source,suggestion",
      ),
    };
  }
  if (!["Muse", "Codex"].includes(source) || !summary?.trim())
    throw Error("status ou Codex|Muse résumé [titre minutes]");
  if (paused.includes(source)) throw Error("Import suspendu");
  const runId = key(source);
  if (await lookup(source)) return { runId, created: 0 };
  const report = {
    source,
    runId,
    date: new Date().toISOString(),
    state,
    summary,
    simulation: false,
  };
  if (title) report.suggestion = { title, duration: Number(duration) };
  const created = await call("importReports", {
    payload: JSON.stringify(report),
  });
  if (!(await lookup(source))) throw Error("Réception non confirmée");
  return { runId, created };
}
module.exports = daily;
if (require.main === module)
  daily(process.argv.slice(2))
    .then((v) => console.log(JSON.stringify(v)))
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
