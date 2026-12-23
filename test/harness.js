const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { chromium } = require("playwright-core");
const { once } = require("node:events");
module.exports = async function harness(t, port) {
  const root = "http://127.0.0.1:" + port;
  const api = root + "/odata/v4/agenda/";
  async function call(route, data, who = "hamza", status = 200) {
    const r = await fetch(api + route, {
      method: data ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " +
          Buffer.from(who === "hamza" ? "hamza:demo1" : "test:demo2").toString(
            "base64",
          ),
        "Content-Type": "application/json",
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const body = await r.text();
    assert.equal(r.status, status, body);
    return JSON.parse(body);
  }

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "orkestra-"));
  let child, browser;
  async function start() {
    child = spawn(process.execPath, ["server.js"], {
      env: {
        ...process.env,
        PORT: String(port),
        ORK_TEST_DB: path.join(folder, "test.sqlite"),
      },
    });
    child.stderr.on("data", (s) => {
      if (process.env.DEBUG_TEST) console.error(String(s));
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Démarrage trop long")),
        15000,
      );
      child.stdout.on("data", (s) => {
        if (String(s).includes(root)) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(Error("Serveur arrêté"));
      });
    });
  }
  async function stop() {
    if (child && child.exitCode === null && !child.killed) {
      const end = once(child, "exit");
      child.kill();
      await end;
    }
  }
  t.after(async () => {
    await browser?.close();
    await stop();
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  });
  await start();
  return {
    root,
    api,
    call,
    start,
    stop,
    launch: async () =>
      (browser = await chromium.launch({ channel: "chrome" })),
  };
};
