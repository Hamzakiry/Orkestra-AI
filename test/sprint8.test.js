const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const harness = require("./harness");
test("Sprint 8 · recette locale", async (t) => {
  const { root, call, launch } = await harness(t, 45113);
  const browser = await launch();
  for (const width of [390, 1440])
    await t.test("Parcours " + width, async () => {
      const touch = width === 390;
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        hasTouch: touch,
        timezoneId: "Africa/Casablanca",
      });
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.clock.setFixedTime(new Date("2030-05-15T06:00Z"));
      await page.goto(root);
      await page.waitForSelector("#morning h2");
      const activate = async (s) => {
        const el = page.locator(s).first();
        await el.waitFor();
        if (touch) await el.tap();
        else {
          await el.focus();
          await page.keyboard.press("Enter");
        }
      };
      const name = "Relecture " + width;
      await activate("#add");
      await page.fill("#name", name);
      await page.fill("#start", touch ? "09:00" : "11:00");
      await activate("#form button");
      const row = '#list button:has-text("' + name + '")';
      await activate(row);
      await activate("#modify");
      await page.fill("#start", touch ? "10:00" : "12:00");
      await activate("#form button");
      await page
        .locator('#list button:has-text("' + (touch ? "10:00" : "12:00") + '")')
        .waitFor();
      await activate("#planner");
      await activate("#newDraft");
      await page.fill(".taskName", "Validation " + width);
      await activate("#calculate");
      await activate("#applyDay");
      await page
        .locator('#list button:has-text("Validation ' + width + '")')
        .waitFor();
      const acts = (await call("Activities")).value;
      assert.equal(acts.filter((a) => a.title === name).length, 1);
      assert.equal(acts.find((a) => a.title === name).revision, 2);
      await activate("#pilot summary");
      for (let d = 15; d <= 19; d++) {
        if (d > 15) {
          await page.clock.setFixedTime(new Date("2030-05-" + d + "T06:00Z"));
          await page.reload();
          await page.waitForSelector("#morning h2");
          if (!(await page.locator("#pilot").evaluate((el) => el.open)))
            await activate("#pilot summary");
        }
        // Temps fictif contrôlé uniquement dans le navigateur de test.
        await page.evaluate(() => {
          performance.now = () => 1000;
        });
        await activate("#chrono");
        await page.evaluate((d) => {
          performance.now = () => 1000 + d * 1000;
        }, d);
        await activate("#chrono");
        await page.fill("#changes", String(d - 15));
        await activate("#pilotForm button");
        assert.equal(await page.locator("#chrono").isDisabled(), true);
        assert.equal(await page.locator("#pilotDays li").count(), d - 14);
      }
      assert.match(await page.innerText("#pilotResult"), /17.0 s .*total : 10/);
      const download = page.waitForEvent("download");
      await activate("#pilotExport");
      const csv = fs.readFileSync(await (await download).path(), "utf8");
      assert.equal(csv.split("\n").length, 6);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      if (process.env.SPRINT8)
        await page
          .locator("#pilot")
          .screenshot({ path: "Sprint8-" + width + ".png" });
      await page.evaluate(() => switchUser());
      await page.waitForFunction(
        () => document.getElementById("pilotCount").textContent === "0 / 5",
      );
      assert.deepEqual(errors, []);
      await page.close();
    });
});
