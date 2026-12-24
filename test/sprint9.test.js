const { test } = require("node:test");
const assert = require("node:assert/strict");
const harness = require("./harness");
const codex = require("../tools/codex");
const muse = require("../app/exemples/muse.json");
const fs = require("node:fs");
test("Sprint 9 · calendrier et rapports locaux", async (t) => {
  const port = 45119;
  const { call, root, start, stop, launch } = await harness(t, port);
  const day = "2032-02-29",
    job = {
      title: "Relire la documentation CAP",
      day,
      time: "09:00",
      duration: 30,
      locked: false,
      done: false,
      priority: 1,
      dueAt: "2032-02-29T12:00:00Z",
    };
  await t.test("Échéances, réouverture, isolation et persistance", async () => {
    await call("save", { ...job, priority: 5 }, "hamza", 400);
    await call("save", { ...job, dueAt: "2032-02-28T00:00:00Z" }, "hamza", 400);
    await call("save", job);
    await call("save", {
      ...job,
      title: "Réunion de suivi",
      day: "2032-02-12",
      priority: 2,
      dueAt: null,
    });
    const payload = JSON.stringify({
      day,
      revision: 0,
      from: "10:00",
      to: "16:00",
      pauses: [],
      items: [
        {
          title: "Tester les imports",
          duration: 45,
          priority: 3,
          due: "15:00",
        },
      ],
    });
    const preview = (await call("propose", { payload })).value;
    await call("approvePlan", { payload, preview });
    await stop();
    await start();
    const tasks = (await call("Activities")).value;
    assert.equal(tasks.length, 3);
    const planned = tasks.find((a) => a.priority === 3);
    assert.equal(
      require("moment-timezone")
        .tz(planned.dueAt, "Africa/Casablanca")
        .format("HH:mm"),
      "15:00",
    );
    assert.equal((await call("Activities", null, "test")).value.length, 0);
  });
  await t.test("Codex · dépôt, consultation et nouvel envoi", async () => {
    const receipt = await codex(
      ["submit", "Bilan du test automatisé", "Contrôler le planning", "30"],
      port,
    );
    try {
      assert.equal(receipt.created, 1);
      assert.equal(
        (await codex(["check", receipt.runId], port)).decision,
        "pending",
      );
      assert.equal((await codex(["send", receipt.file], port)).created, 0);
    } finally {
      fs.unlinkSync(receipt.file);
    }
  });
  const browser = await launch();
  for (const width of [1440, 390])
    await t.test("Calendrier et aperçu Muse " + width, async () => {
      const p = await browser.newPage({
        viewport: { width, height: 960 },
        hasTouch: width === 390,
      });
      p.setDefaultTimeout(5000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(root);
      await p.waitForSelector("#morning h2");
      await p.fill("#picker", day);
      await p.locator("#picker").dispatchEvent("change");
      await p.click("#byMonth");
      await p.waitForSelector(
        '#month [data-day="2032-02-29"][aria-pressed=true]',
      );
      await p.click("#calNext");
      assert.equal(await p.inputValue("#picker"), "2032-03-29");
      await p.click("#calPrev");
      await p.click('#month [data-day="2032-02-12"]');
      assert.match(await p.innerText("#dayFocus"), /Réunion/);
      await p.click('#month [data-day="2032-02-29"]');
      assert.match(await p.innerText("#dayFocus"), /Priorité haute/);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      if (process.env.SPRINT9)
        await p
          .locator("#weekly")
          .screenshot({ path: "Sprint9-" + width + ".png" });
      await p.locator("#dayFocus button").first().click();
      await p.click("#modify");
      assert.equal(await p.inputValue("#importance"), "1");
      assert.ok(await p.inputValue("#deadline"));
      await p.selectOption("#importance", "1");
      await p.click("#form button");
      await p.waitForSelector("#form", { state: "hidden" });
      await p.click("#byWeek");
      assert.equal(await p.locator("#week button").count(), 7);
      await p.click("#history");
      await p.click("#pasteReport");
      await p.fill("#pasteText", "{");
      assert.ok(await p.isDisabled("#acceptReport"));
      const report = { ...muse, runId: "test-muse-" + width };
      const before = (await call("Reports")).value.length;
      await p.fill(
        "#pasteText",
        width === 390
          ? JSON.stringify(report)
          : JSON.stringify({ payload: JSON.stringify(report) }),
      );
      assert.match(await p.innerText("#previewReport"), /Muse/);
      assert.equal((await call("Reports")).value.length, before);
      await p.click("#acceptReport");
      await p.waitForSelector("#pasteText", { state: "hidden" });
      assert.equal((await call("Reports")).value.length, before + 1);
      assert.deepEqual(errors, []);
      await p.close();
    });
});
