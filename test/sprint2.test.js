const { test } = require("node:test");
const assert = require("node:assert/strict");
test("Sprint 2", async (t) => {
  const { root, api, call, start, stop, launch } = await require("./harness")(
    t,
    45104,
  );
  const task = {
    title: "Cours du soir",
    day: "2026-12-21",
    time: "23:30",
    duration: 60,
    locked: true,
    done: false,
  };
  const { value: ID } = await call("save", task);
  await stop();
  await start();
  await t.test("SQLite et cloisonnement", async () => {
    assert.equal((await call("Activities")).value[0].ID, ID);
    assert.equal((await call("Activities", null, "test")).value.length, 0);
    await call("save", { ...task, ID, revision: 1 }, "test", 404);
    await call("remove", { ID, revision: 1 }, "test", 404);
    assert.equal((await fetch(api + "Activities")).status, 401);
  });
  await t.test("Créneaux et verrouillage", async () => {
    await call(
      "save",
      { ...task, ID, revision: 1, locked: false, time: "20:00" },
      "hamza",
      409,
    );
    await call("remove", { ID, revision: 1 }, "hamza", 409);
    const after = {
      ...task,
      day: "2026-12-22",
      title: "Relecture",
      locked: false,
      time: "00:20",
    };
    await call("save", after, "hamza", 409);
    await call("save", { ...after, time: "00:30" });
    await call("save", { ...task, ID, revision: 1, done: true });
    await call("save", { ...task, ID, revision: 1 }, "hamza", 409);
  });
  const browser = await launch();
  for (const width of [390, 1440])
    await t.test("Agenda " + width, async () => {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        timezoneId: "America/New_York",
      });
      page.setDefaultTimeout(3500);
      page.on("pageerror", (e) => console.log(e.message));
      await page.goto(root);
      await page.waitForSelector("#week button");
      await page.fill("#picker", "2026-12-21");
      await page.locator("#picker").dispatchEvent("change");
      assert.equal(await page.locator("#week button").count(), 7);
      await page.locator(".row").first().waitFor();
      assert.match(await page.innerText("#list"), /23:30.*Cours du soir/s);
      await page.locator("#week button").nth(1).click();
      assert.match(await page.innerText("#list"), /00:00.*suite.*00:30/s);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      if (process.env.CAPTURES)
        await page.screenshot({
          path: "Sprint2-" + width + ".png",
          fullPage: true,
        });
      await page.getByText("Aujourd’hui", { exact: true }).click();
      assert.equal(
        await page.inputValue("#picker"),
        require("moment-timezone").tz("Africa/Casablanca").format("YYYY-MM-DD"),
      );
      await page.click("#add");
      await page.fill("#name", "Essai " + width);
      await page.fill("#date", "2027-01-12");
      await page.fill("#start", width === 390 ? "09:00" : "11:00");
      await page.click("#form button");
      await page
        .locator("#list")
        .getByText("Essai " + width, { exact: true })
        .first()
        .waitFor();
      await page.close();
    });
});
