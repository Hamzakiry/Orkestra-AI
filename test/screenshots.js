const { test } = require("node:test");
const assert = require("node:assert/strict");
const harness = require("./harness");

test("Capture du parcours sur une base temporaire", async (t) => {
  const { call, launch, root } = await harness(t, 45147);
  const day = "2027-01-12";
  const save = (title, time, duration, priority, extra = {}) =>
    call(
      "save",
      {
        title,
        day,
        time,
        duration,
        priority,
        locked: false,
        done: false,
        ...extra,
      },
      "test",
    );
  await save("Relire la spécification OData", "08:00", 30, 2);
  await save("Tester les imports SAP CAP", "09:30", 60, 1);
  await save("Revue de projet", "11:00", 45, 2, { locked: true });
  await save("Documenter les cas de test", "14:00", 60, 2);
  for (const d of [4, 5, 6, 8, 11, 13, 14, 15, 18, 19, 21, 22, 27])
    await save("Atelier SAP CAP", "10:00", 60, 2, {
      day: "2027-01-" + String(d).padStart(2, "0"),
      done: d < 12,
    });
  for (const [source, title, duration] of [
    ["Muse", "Comparer les offres de stage SAP", 30],
    ["Codex", "Vérifier le traitement des doublons", 20],
  ]) {
    const report = {
      source,
      runId: "demo-" + source,
      date: "2027-01-12T07:00:00Z",
      state: "success",
      simulation: true,
      summary: "SIMULATION · " + title,
      suggestion: { title, duration },
    };
    await call("importReports", { payload: JSON.stringify(report) }, "test");
  }
  const browser = await launch();
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 900 : 914 },
      locale: "fr-FR",
      deviceScaleFactor: 1.5,
    });
    page.setDefaultTimeout(4000);
    await page.clock.setFixedTime(new Date("2027-01-12T09:00:00Z"));
    await page.goto(root);
    await page.waitForSelector("#morning h2");
    await page.locator('button[onclick="switchUser()"]').click();
    await page.locator(".workProposal").first().waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await page.locator(".workProposal").count(), 2);
    assert.equal(await page.locator(".workItem").count(), 4);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    if (width === 390) {
      await page.locator("#myWork").screenshot({ path: "docs/mobile.png" });
    } else {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: "docs/day.png" });
      await page.click("#byMonth");
      await page.locator("#month button").first().waitFor();
      await page.mouse.move(0, 0);
      await page.locator("#weekly").screenshot({ path: "docs/month.png" });
      await page.click("#planner");
      await page.click("#newDraft");
      await page.fill(".taskName", "Préparer le bilan du sprint");
      await page.click("#calculate");
      await page.locator("#applyDay").waitFor();
      await page.locator("#box").screenshot({ path: "docs/preview.png" });
    }
    await page.close();
  }
});
