const { test } = require("node:test");
const assert = require("node:assert/strict");
const { schedule } = require("../srv/planner");
const day = "2030-05-16";
const item = (title, duration, priority = 2, due = "") => ({
  title,
  duration,
  priority,
  due,
});
const base = {
  day,
  from: "09:00",
  to: "13:00",
  pauses: [{ from: "11:00", to: "12:00" }],
  revision: 0,
  items: [
    item("Longue", 300),
    item("Normale", 60),
    item("Haute", 60, 1),
    item("Urgente", 30, 3, "09:30"),
  ],
};
test("Priorité, échéance, pause et durée", () => {
  const r = schedule(base, [], [], 0);
  assert.deepEqual(
    r.added.map((a) => a.title),
    ["Urgente", "Haute", "Normale"],
  );
  assert.equal(r.skipped[0].title, "Longue");
  assert.equal(
    require("moment-timezone")
      .tz(r.added[2].startsAt, "Africa/Casablanca")
      .format("HH:mm"),
    "12:00",
  );
  assert.throws(() => schedule({ ...base, to: "08:00" }, [], []));
  assert.throws(() =>
    schedule({ ...base, pauses: [{ from: "12:00", to: "11:30" }] }, [], []),
  );
});
test("Comparaison, refus, validation et restauration", async (t) => {
  const { call, start, stop, root, launch } = await require("./harness")(
    t,
    45111,
  );
  const fixture = {
    day,
    title: "Rendez-vous",
    time: "10:00",
    duration: 60,
    locked: true,
    done: false,
  };
  await call("save", fixture);
  const data = { payload: JSON.stringify(base) };
  const preview = (await call("propose", data)).value;
  assert.equal(JSON.parse(preview).plan.added.length, 2);
  assert.equal((await call("DayPlans")).value.length, 0);
  await call("approvePlan", { ...data, preview: "faux" }, "hamza", 409);
  const browser = await launch();
  for (const width of [390, 1440]) {
    const p = await browser.newPage({ viewport: { width, height: 930 } });
    p.setDefaultTimeout(5000);
    p.on("pageerror", (e) => console.log(e.message));
    await p.goto(root);
    await p.waitForSelector("#morning h2");
    await p.fill("#picker", day);
    await p.press("#picker", "Tab");
    await p.click("#planner");
    await p.click("#pause");
    await p.click("#newDraft");
    await p.fill(".taskName", "Relire les résultats");
    await p.click("#calculate");
    await p.waitForSelector("#applyDay");
    await p.getByText("Rendez-vous · Fixe").first().waitFor();
    assert.ok(
      await p.evaluate(
        () =>
          document.querySelector("dialog").scrollWidth <=
          document.querySelector("dialog").clientWidth,
      ),
    );
    if (process.env.CAPTURES)
      await p.screenshot({ path: "Sprint6-" + width + ".png" });
    if (width === 390) {
      await p.click("#discardDay");
      assert.equal((await call("Activities")).value.length, 1);
      assert.equal((await call("DayPlans")).value.length, 0);
    } else {
      await p.click("#applyDay");
      await p.waitForSelector("#applyDay", { state: "hidden" });
      await stop();
      await start();
      assert.equal((await call("Activities")).value.length, 2);
      assert.equal((await call("DayPlans", null, "test")).value.length, 0);
      await p.click("#planner");
      assert.equal(await p.inputValue("#rests .from"), "12:00");
      await p.click("#undoDay");
      await p.click("#restore");
      await p.waitForSelector("#restore", { state: "hidden" });
      assert.equal((await call("Activities")).value.length, 1);
    }
    await p.close();
  }
  const report = require("../app/exemples/comparaison.json")[0];
  await call("importReports", { payload: JSON.stringify(report) });
  const ID = (await call("Reports")).value[0].ID;
  const propose = async (revision) => {
    const payload = JSON.stringify({
      ...base,
      revision,
      items: [{ reportID: ID, priority: 1 }, item("Libre", 45)],
    });
    return { payload, preview: (await call("propose", { payload })).value };
  };
  const proposal = await propose(2);
  await call("approvePlan", proposal);
  await call("approvePlan", proposal, "hamza", 409);
  assert.equal((await call("Reports")).value[0].decision, "planned");
  await call("undoPlan", { dayKey: day, revision: 3 });
  assert.equal((await call("Reports")).value[0].decision, "pending");
  await call("approvePlan", await propose(4));
  const created = (await call("Activities")).value.find(
    (a) => a.title === "Libre",
  );
  await call("save", {
    ...fixture,
    ID: created.ID,
    revision: 1,
    locked: false,
    time: "12:00",
    duration: 30,
    title: "Retouchée",
  });
  await call("undoPlan", { dayKey: day, revision: 5 }, "hamza", 409);
  assert.equal((await call("Activities")).value.length, 3);
  assert.equal((await call("Reports")).value[0].decision, "planned");
});
