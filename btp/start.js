const cds = require("@sap/cds");
const { auth, db } = cds.env.requires;
if (
  process.env.NODE_ENV !== "production" ||
  auth.kind !== "xsuaa" ||
  db.kind !== "hana" ||
  !auth.credentials?.xsappname ||
  !db.credentials?.host
) {
  throw Error("Liaisons XSUAA et HANA requises pour Orkestra Trial.");
}
cds.on("bootstrap", (app) => {
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.path.startsWith("/odata/v4/agenda/") &&
      req.headers.authorization?.startsWith("Bearer ")
    )
      return next();
    res.sendStatus(req.path.startsWith("/odata/v4/agenda/") ? 401 : 404);
  });
});
cds.exec("all");
