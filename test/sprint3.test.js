const { test } = require("node:test");
const assert = require("node:assert/strict");
const muse = require("../app/exemples/muse.json");
const codex = require("../app/exemples/codex.json");
test("Sprint 3", async (t) => {
  const { root, call, start, stop, launch } = await require("./harness")(
    t,
    45105,
  );
  const ingest = (data, status) =>
    call("importReports", { payload: JSON.stringify(data) }, "hamza", status);
  const list = async (who) => (await call("Reports", null, who)).value;
  await t.test("Validation et annulation du lot", async () => {
    const e = await ingest(
      [muse, { ...codex, date: "2027-02-30T08:30:00Z" }],
      400,
    );
    assert.match(e.error.message, /Date invalide/);
    assert.equal((await list()).length, 0);
    for (const field of [
      "source",
      "runId",
      "date",
      "state",
      "summary",
      "simulation",
    ])
      await ingest({ ...muse, [field]: undefined }, 400);
    assert.equal((await ingest([muse, codex])).value, 2);
    assert.equal((await ingest([muse, codex])).value, 0);
    await ingest(
      [
        { ...muse, runId: "nouveau" },
        { ...codex, summary: "Autre résumé" },
      ],
      409,
    );
    assert.equal((await list()).length, 2);
  });
  await stop();
  await start();
  const reports = await list(),
    reportID = reports.find((r) => r.source === "Muse").ID;
  const task = {
    reportID,
    title: "Essai",
    day: "2027-01-05",
    time: "09:00",
    duration: 30,
    locked: false,
    done: false,
  };
  await t.test("Isolation, refus et unicité", async () => {
    assert.equal(reports.length, 2);
    assert.equal((await list("test")).length, 0);
    await call("decline", { reportID }, "test", 409);
    await call("save", task, "test", 409);
    const other = reports.find((r) => r.source === "Codex").ID;
    await call("decline", { reportID: other });
    await call("save", { ...task, reportID: other }, "hamza", 409);
    assert.equal((await call("Activities")).value.length, 0);
    const { value: ID } = await call("save", task);
    await call("save", { ...task, time: "11:00" }, "hamza", 409);
    const { reportID: ignored, ...manual } = task;
    await call("save", { ...manual, title: "Modifiée", revision: 1, ID });
    assert.equal((await list()).find((r) => r.ID === reportID).activityID, ID);
    assert.equal((await call("Activities")).value.length, 1);
  });
  const browser = await launch();
  for (const width of [390, 1440])
    await t.test("Rapports " + width, async () => {
      const p = await browser.newPage({ viewport: { width, height: 940 } });
      p.on("pageerror", (e) => console.log(e.message));
      p.setDefaultTimeout(4500);
      await p.goto(root);
      await p.waitForSelector("#week button");
      await p.getByText("Changer de profil").click();
      await p.getByText("Profil de test", { exact: true }).waitFor();
      await p.click("#history");
      if (width === 390) await p.click("#examples");
      else
        await p.setInputFiles("#file", [
          "app/exemples/muse.json",
          "app/exemples/codex.json",
        ]);
      await p
        .locator("#notice")
        .filter({ hasText: width === 390 ? "2 rapports importés" : "2 déjà" })
        .waitFor();
      await p.locator(".report").nth(1).waitFor();
      assert.equal(await p.locator(".report").count(), 2);
      assert.equal(await p.locator(".report .badge").count(), 2);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      if (process.env.CAPTURES)
        await p.screenshot({
          path: "Sprint3-" + width + ".png",
          fullPage: true,
        });
      if (width === 1440) {
        await p.locator(".report").first().click();
        await p.click("#no");
        await p.locator(".report").filter({ hasText: "Refusée" }).waitFor();
        await p.locator(".report").nth(1).click();
        await p.click("#plan");
        await p.fill("#start", "10:00");
        await p.click("#form button");
        await p.click("#list .row");
        await p.click("#origin");
        await p.click("#linked");
        await p.click("#modify");
        await p.fill("#name", "Titre revu");
        await p.click("#form button");
        await p.locator("#list").getByText("Titre revu").waitFor();
        assert.equal((await call("Activities", null, "test")).value.length, 1);
      }
      await p.close();
    });
});
