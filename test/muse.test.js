const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const harness = require("./harness");
test("Muse · trois rapports de simulation du 21 décembre 2026", async (t) => {
  const { root, call, launch, stop, start } = await harness(t, 45106);
  const dir = path.join(__dirname, "fixtures", "muse");
  const files = fs
    .readdirSync(dir)
    .filter((s) => s.endsWith(".json"))
    .sort()
    .map((s) => path.join(dir, s));
  const input = files.map((s) => JSON.parse(fs.readFileSync(s, "utf8")));
  assert.equal(input.length, 3);
  const browser = await launch();
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  p.setDefaultTimeout(5000);
  await p.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(root + "/")
      ? route.continue()
      : route.abort(),
  );
  await p.goto(root);
  await p.waitForSelector("#week button");
  await p.click("#history");
  async function upload(expected) {
    const result = p.waitForResponse((r) => r.url().endsWith("/importReports"));
    await p.setInputFiles("#file", files);
    const response = await result;
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).value, expected);
    await p
      .locator("#notice")
      .filter({ hasText: expected + " rapport" })
      .waitFor();
    await p.locator(".report").nth(2).waitFor();
    assert.equal(await p.locator(".report").count(), 3);
    assert.equal(await p.locator(".report .badge").count(), 3);
  }
  await upload(3);
  if (process.env.CAPTURES)
    await p.screenshot({ path: "Muse-import.png", fullPage: true });
  await upload(0);
  await p.close();
  await stop();
  await start();
  const list = async () => (await call("Reports")).value;
  const rows = await list();
  assert.equal(rows.length, 3);
  for (const data of input) {
    const row = rows.find((x) => x.runId === data.runId);
    assert.equal(row.source, "Muse");
    assert.equal(row.simulation, true);
    assert.equal(Date.parse(row.runDate), Date.parse(data.date));
    assert.equal(row.state, data.state);
    assert.equal(row.summary, data.summary);
    assert.equal(row.suggestion, data.suggestion.title);
    assert.equal(row.duration, data.suggestion.duration);
    assert.equal(row.decision, "pending");
  }
  assert.equal((await call("Reports", null, "test")).value.length, 0);
  const changed = { ...input[0], summary: "SIMULATION - contenu différent" };
  await call(
    "importReports",
    { payload: JSON.stringify(changed) },
    "hamza",
    409,
  );
  assert.equal(
    (await list()).find((r) => r.runId === changed.runId).summary,
    input[0].summary,
  );
  assert.equal((await call("Activities")).value.length, 0);
  const raw = await fetch(root + "/odata/v4/agenda/importReports", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": input[0].runId,
      Authorization: "Basic " + Buffer.from("hamza:demo1").toString("base64"),
    },
    body: JSON.stringify(input[0]),
  });
  console.log(
    "POST brut du rapport vers action OData",
    raw.status,
    (await raw.text()).slice(0, 165),
  );
  assert.equal(raw.status, 400);
});
