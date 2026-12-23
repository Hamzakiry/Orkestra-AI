const { test } = require("node:test");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const assert = require("node:assert/strict");
test("ORK-5 · Muse OData V4 en boucle locale", async (t) => {
  const { call, start, stop } = await require("./harness")(t, 45107);
  const { stdout, stderr } = await promisify(execFile)(
    "python",
    ["-I", "-X", "utf8", "test/muse-odata.py"],
    { timeout: 30000 },
  );
  console.log(stderr, stdout);
  await stop();
  await start();
  const rows = (await call("Reports")).value;
  assert.equal(rows.length, 5);
  assert.equal(rows.filter((r) => r.runId.length === 100).length, 1);
  assert.ok(rows.every((r) => r.runId.length <= 100));
  assert.ok(
    rows.every(
      (r) => r.simulation && r.decision === "pending" && r.source === "Muse",
    ),
  );
  assert.equal((await call("Activities")).value.length, 0);
  assert.equal((await call("Reports", null, "test")).value.length, 0);
});
