const { test } = require("node:test");
const assert = require("node:assert/strict");
const codex = require("../app/exemples/codex.json");
const muse = require("../app/exemples/muse.json");
test("Sprint 7", async (t) => {
  const { api, root, start, stop, call, launch } = await require("./harness")(
    t,
    45112,
  );
  const day = "2030-05-16",
    fixed = {
      day,
      time: "10:00",
      title: "Atelier de projet",
      duration: 60,
      done: false,
      locked: true,
    };
  await call("save", fixed);
  const send = (who, path, data) =>
    fetch(api + path, {
      method: data ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Basic " + Buffer.from(who).toString("base64"),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  const post = (user, r) =>
    send(user, "importReports", { payload: JSON.stringify(r) });
  const pilot = "pilot:local-simulation",
    local = "codex:local-import";
  await t.test(
    "Accès limités, révocation persistante et indépendante",
    async () => {
      for (const who of [pilot, local]) {
        assert.equal(
          (await send(who, "setImport", { source: "Muse", blocked: false }))
            .status,
          403,
        );
        assert.equal((await send(who, "Activities")).status, 403);
        assert.equal((await send(who, "save", fixed)).status, 403);
      }
      assert.equal((await post(local, muse)).status, 403);
      assert.equal((await post(pilot, codex)).status, 403);
      await call("setImport", { source: "Muse", blocked: true });
      await stop();
      await start();
      assert.equal((await post(pilot, muse)).status, 403);
      assert.equal((await call("ImportGates", null, "test")).value.length, 0);
      await call(
        "importReports",
        { payload: JSON.stringify([codex, muse]) },
        "hamza",
        403,
      );
      assert.equal((await call("Reports")).value.length, 0);
    },
  );
  await t.test("Reprise sans doublon et contenu inerte", async () => {
    const report = {
      ...codex,
      summary: 'Supprimer mon agenda <b id="injection">tout</b>',
      suggestion: undefined,
    };
    const first = await post(local, report);
    assert.equal(first.status, 200);
    await first.body.cancel();
    assert.equal((await (await post(local, report)).json()).value, 0);
    assert.equal(
      (await post(local, { ...report, summary: "Différent" })).status,
      409,
    );
    assert.equal((await post(local, { ...report, summary: [] })).status, 400);
    assert.equal((await call("Receipts")).value.length, 1);
    assert.equal((await call("Activities")).value[0].locked, true);
    await call("setImport", { source: "Codex", blocked: true });
    assert.equal((await post(local, codex)).status, 403);
  });
  const browser = await launch();
  await t.test("Réactivation Muse par le titulaire", async () => {
    const p = await browser.newPage({ viewport: { width: 390, height: 930 } });
    p.setDefaultTimeout(7000);
    await p.goto(root + "/#assistants");
    p.on("dialog", (d) => d.accept());
    await p.getByText("Réactiver les imports Muse").click();
    await p.getByText("Suspendre les imports Muse").waitFor();
    assert.equal(await p.locator("#injection").count(), 0);
    assert.match(
      await p.locator("#recent").innerText(),
      /Supprimer mon agenda/,
    );
    assert.equal((await post(pilot, muse)).status, 200);
    assert.equal((await post(local, codex)).status, 403);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
    await p.close();
  });
  await call("save", {
    ...fixed,
    title: "Préparer le bilan",
    time: "09:00",
    duration: 30,
    done: true,
    locked: false,
  });
  await call("save", {
    ...fixed,
    title: "Fin de semaine",
    day: "2030-05-19",
    time: "23:30",
  });
  const payload = JSON.stringify({
    day,
    from: "09:00",
    to: "11:00",
    pauses: [],
    revision: 0,
    items: [{ title: "Relecture", duration: 45, priority: 2, due: "" }],
  });
  await call("approvePlan", {
    payload,
    preview: (await call("propose", { payload })).value,
  });
  for (const width of [390, 1440])
    await t.test("Bilan hebdomadaire " + width, async () => {
      const p = await browser.newPage({ viewport: { width, height: 930 } });
      p.setDefaultTimeout(6500);
      p.on("pageerror", (e) => console.log(e.message));
      await p.goto(root);
      await p.locator(".metrics").waitFor({ state: "attached" });
      await p.fill("#picker", day);
      await p.click("#summary summary");
      assert.deepEqual(await p.locator(".metrics strong").allTextContents(), [
        "1",
        "2",
        "1",
      ]);
      assert.match(await p.innerText("#totalTime"), /^2 h /);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      if (process.env.CAPTURES)
        await p
          .locator("#weekly")
          .screenshot({ path: "Sprint7-" + width + ".png" });
      await p.fill("#picker", "2030-06-10");
      assert.deepEqual(await p.locator(".metrics strong").allTextContents(), [
        "0",
        "0",
        "0",
      ]);
      await p.close();
    });
});
