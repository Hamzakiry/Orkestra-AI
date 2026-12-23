const { test } = require("node:test");
const assert = require("node:assert/strict");
const codex = require("../tools/codex");
test("Sprint 4 · Codex et suivi", async (t) => {
  const port = 45108;
  const { root, call, start, stop, launch } = await require("./harness")(
    t,
    port,
  );
  const send = (file) => codex(["send", file], port);
  const status = () => codex(["status"], port);
  const file = "app/exemples/codex.json";
  await t.test("Lecture, dépôt Codex, dédoublonnage et droits", async () => {
    assert.equal((await status()).hasReport, false);
    assert.equal((await send(file)).created, 1);
    const r = (await call("Receipts")).value[0];
    assert.equal(r.channel, "codex-local");
    assert.equal((await send(file)).created, 0);
    assert.deepEqual((await call("Receipts")).value, [r]);
    assert.equal((await status()).hasReport, true);
    assert.equal((await call("Receipts", null, "test")).value.length, 0);
    assert.equal((await call("Activities")).value.length, 0);
    await stop();
    await start();
    assert.deepEqual((await call("Receipts")).value, [r]);
  });
  const browser = await launch();
  for (const width of [1440, 390])
    await t.test(
      "Suivi à " + width + " px et indisponibilité de Muse",
      async () => {
        const p = await browser.newPage({ viewport: { width, height: 960 } });
        p.on("pageerror", (e) => console.log(e.message));
        p.setDefaultTimeout(4500);
        await p.goto(root + "/#assistants");
        await p
          .getByText("Simulation · Dépôt local", { exact: true })
          .waitFor();
        if (width === 1440) {
          await p.click("#history");
          await p.setInputFiles(
            "#file",
            "test/fixtures/muse/01-veille-pfe-sap-ia-simulation.json",
          );
          await p.locator(".report").nth(1).waitFor();
          await p.click("#sourcesTab");
        }
        await p
          .getByText("Simulation · Import manuel", { exact: true })
          .waitFor();
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
        if (process.env.CAPTURES)
          await p.screenshot({
            path: "Sprint4-" + width + ".png",
            fullPage: true,
          });
        await p.route("**/Reports?*", (route) =>
          route.request().url().includes("Muse")
            ? route.abort()
            : route.continue(),
        );
        await p.click("#refresh");
        await p.getByText("Lecture indisponible", { exact: true }).waitFor();
        await p.locator("#cards button").first().click();
        await p.locator(".report").click();
        await p.click(".close");
        await p.click("#daily");
        await p.click("#add");
        await p.fill("#name", "Agenda indépendant");
        await p.fill("#date", width === 390 ? "2027-01-15" : "2027-01-16");
        await p.fill("#start", "09:30");
        await p.click("#form button");
        await p.locator("#list .row").first().waitFor();
        await p.close();
      },
    );
  assert.equal((await call("Activities")).value.length, 2);
});
