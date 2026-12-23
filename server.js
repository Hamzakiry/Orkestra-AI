const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const cds = require("@sap/cds");
const port = Number(process.env.PORT || 4108);
const url = process.env.ORK_TEST_DB || "agenda.sqlite";
async function main() {
  const app = (cds.app = express());
  app.use((req, res, next) => {
    if (
      !["localhost:" + port, "127.0.0.1:" + port].includes(req.headers.host) ||
      (req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host)
    )
      return res.sendStatus(403);
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/moment.js", (_, res) =>
    res.sendFile(require.resolve("moment/min/moment.min.js")),
  );
  app.get("/zone.js", (_, res) =>
    res.sendFile(
      require.resolve("moment-timezone/builds/moment-timezone-with-data.min.js"),
    ),
  );
  app.use(express.static(path.join(__dirname, "app")));
  cds.env.requires.db.credentials.url = url;
  cds.model = await cds.load("*");
  const fresh = !fs.existsSync(url);
  const db = await cds.connect.to("db");
  if (fresh) await cds.deploy(cds.model).to(db);
  else {
    // Migration additive des bases des sprints précédents.
    const ddl = cds.compile.to.sql(cds.model, { dialect: "sqlite" });
    await db.tx(async (tx) => {
      for (const sql of ddl) {
        if (
          /^CREATE (TABLE orkestra_|VIEW Agenda_)(Reports|Receipts|Merges|DayPlans|ImportGates)\b/.test(
            sql,
          )
        ) {
          await tx.run(
            sql.replace(/^CREATE (TABLE|VIEW) /, "CREATE $1 IF NOT EXISTS "),
          );
        }
      }
    });
  }
  await cds.serve("all").in(app);
  app.listen(port, "127.0.0.1", () =>
    console.log("Orkestra http://127.0.0.1:" + port),
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
