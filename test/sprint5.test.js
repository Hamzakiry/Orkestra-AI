const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { priority, similarity } = require("../app/brief"),
  { rank } = require("../srv/brief");
const examples = require("../app/exemples/comparaison.json");
test("Trois références maximum et repli sans IA", async () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    ID: String(i),
    decision: "pending",
    suggestion: "Test",
    simulation: i !== 4,
    state: "success",
    runDate: "2026-12-21",
  }));
  assert.equal(priority(rows).items.length, 3);
  assert.equal(priority(rows).items[0].ID, "4");
  assert.equal(similarity(rows[0], rows[4]), 0);
  const env = {
    ORK_AI_REGION: "test",
    ORK_AI_MODEL: "test",
    ORK_AI_DEPLOYMENT: "test",
    ORK_AI_GROUP: "test",
    ORK_AI_BUDGET_EUR: "1",
    ORK_AI_SIMULATION: "approved",
  };
  let n = 0;
  const client = {
    run: async () => {
      n++;
      return { getContent: () => '["3"]' };
    },
  };
  await rank(rows, {}, client);
  assert.equal(n, 0);
  assert.equal((await rank(rows, env, client)).items[0].ID, "3");
  assert.equal(n, 1);
  for (const content of [
    '["4"]',
    '["inconnu"]',
    '["1","1"]',
    "[]",
    "erreur",
    '["1","2","3","0"]',
  ]) {
    assert.equal(
      (
        await rank(rows, env, {
          run: async () => ({ getContent: () => content }),
        })
      ).mode,
      "Règles locales",
    );
  }
});
test("Pilote Muse et validation humaine", async (t) => {
  const { api, call, root, launch, stop, start } = await require("./harness")(
    t,
    45109,
  );
  const pilot = async (route, input) =>
    (
      await fetch(api + route, {
        method: input ? "POST" : "GET",
        headers: {
          Authorization:
            "Basic " + Buffer.from("pilot:local-simulation").toString("base64"),
          "Content-Type": "application/json",
        },
        body: input && JSON.stringify({ payload: JSON.stringify(input) }),
      })
    ).status;
  assert.equal(await pilot("Reports"), 403);
  assert.equal(await pilot("importReports", examples[1]), 403);
  assert.equal(
    await pilot("importReports", { ...examples[0], simulation: false }),
    403,
  );
  assert.equal(await pilot("importReports", examples[0]), 200);
  const browser = await launch();
  for (const width of [390, 1440]) {
    const p = await browser.newPage({ viewport: { width, height: 900 } });
    p.setDefaultTimeout(5000);
    p.on("pageerror", (e) => console.log(e.message));
    await p.goto(root);
    await p.waitForSelector("#queue button");
    if (width === 390) await p.click("#tryPair");
    await p.click("#compare");
    assert.equal(await p.isDisabled("#confirmMerge"), true);
    assert.ok(
      await p.evaluate(
        () =>
          document.querySelector("dialog").scrollWidth <=
          document.querySelector("dialog").clientWidth,
      ),
    );
    if (process.env.CAPTURES)
      await p.screenshot({ path: "Sprint5-" + width + ".png" });
    if (width === 390) {
      await p.click(".close");
      assert.equal((await call("Merges")).value.length, 0);
    } else {
      await p.check('[name=chosen][value="1"]');
      await p.click("#confirmMerge");
      await p.waitForSelector("#compare", { state: "detached" });
      await p.click("#queue button");
      await p.click("#partner");
      await p.waitForSelector('dialog .chip:text("Fusionnée")');
    }
    await p.close();
  }
  await stop();
  await start();
  const [link] = (await call("Merges")).value;
  const data = { primaryID: link.primaryID, secondaryID: link.secondaryID };
  await call("merge", data, "hamza", 409);
  await call("merge", data, "test", 409);
  assert.equal((await call("Merges", null, "test")).value.length, 0);
  assert.equal((await call("Activities")).value.length, 0);
  const reports = (await call("Reports")).value;
  assert.equal(reports.length, 2);
  assert.equal(reports.filter((r) => r.decision === "pending").length, 1);
});
