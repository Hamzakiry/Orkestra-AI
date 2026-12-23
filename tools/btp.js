const fs = require("node:fs"),
  assert = require("node:assert/strict");
const dest = "gen/trial/";
assert(!fs.existsSync(dest), "Recompiler avec npm run btp:build");
fs.mkdirSync(dest + "api/app", { recursive: true });
for (const [from, to] of Object.entries({
  "gen/srv/srv": "api/srv",
  "gen/db": "db",
  "app/brief.js": "api/app/brief.js",
  "btp/start.js": "api/start.js",
  "btp/mtad.yaml": "mtad.yaml",
  "xs-security.json": "xs-security.json",
}))
  fs.cpSync(from, dest + to, { recursive: true });
const { name, version, dependencies } = require("../package.json");
const pkg = {
  name,
  version,
  private: true,
  engines: { node: "24.x" },
  scripts: { start: "node start.js" },
  dependencies: Object.fromEntries(
    [
      "@sap/cds",
      "@sap/xssec",
      "@cap-js/hana",
      "moment-timezone",
      "express",
    ].map((k) => [k, dependencies[k]]),
  ),
  cds: { requires: { auth: { kind: "xsuaa" }, db: { kind: "hana" } } },
};
fs.writeFileSync(dest + "api/package.json", JSON.stringify(pkg, null, 2));
for (const f of fs.readdirSync(dest, { recursive: true })) {
  if (fs.statSync(dest + f).isDirectory()) continue;
  assert(!/\.sqlite|\.env|\.pem|\.png|\.log|\.cdsrc-private/i.test(f), f);
  assert(
    !/demo1|demo2|local-simulation|BEGIN PRIVATE KEY/.test(
      fs.readFileSync(dest + f, "utf8"),
    ),
    f,
  );
}
assert(fs.existsSync(dest + "db/src/gen/orkestra.Reports.run.hdbindex"));
console.log("Paquet Trial vérifié, sans agenda local.");
