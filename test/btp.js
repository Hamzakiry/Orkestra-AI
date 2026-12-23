const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync, spawn } = require("node:child_process");
const cwd = "gen/trial/api";
const env = {
  NODE_ENV: "production",
  PORT: "45110",
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
};
test("Aucun démarrage sans liaisons", () => {
  const result = spawnSync(process.execPath, ["start.js"], {
    cwd,
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Liaisons XSUAA et HANA requises/);
});
test("Liaisons simulées, aucun accès anonyme", async (t) => {
  const services = {
    hana: [
      {
        label: "hana",
        name: "orkestra-trial-db",
        plan: "hdi-shared",
        tags: ["hana"],
        credentials: {
          host: "127.0.0.1",
          port: 1,
          user: "test",
          password: "simulated",
        },
      },
    ],
    xsuaa: [
      {
        label: "xsuaa",
        name: "orkestra-trial-auth",
        plan: "application",
        tags: ["xsuaa"],
        credentials: {
          xsappname: "orkestra-trial",
          clientid: "mock",
          clientsecret: "mock",
          url: "https://localhost",
          uaadomain: "localhost",
        },
      },
    ],
  };
  const child = spawn(process.execPath, ["start.js"], {
    cwd,
    env: { ...env, VCAP_SERVICES: JSON.stringify(services) },
  });
  t.after(() => child.kill());
  let log = "";
  child.stdout.on("data", (x) => (log += x));
  child.stderr.on("data", (x) => (log += x));
  const url = "http://127.0.0.1:45110";
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) break;
    if (log.includes("45110")) {
      assert.equal((await fetch(url + "/")).status, 404);
      for (const authorization of ["", "Basic abc", "Bearer invalid"]) {
        const res = await fetch(url + "/odata/v4/agenda/Reports", {
          headers: { authorization },
        });
        assert.equal(res.status, 401);
      }
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(log.slice(-1100));
});
