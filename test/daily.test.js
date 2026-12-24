const { test } = require("node:test");
const assert = require("node:assert/strict");
const daily = require("../tools/daily");
test("Travail personnel · propositions, réception unique et suspension", async (t) => {
  const port = 45125;
  const { call, launch, root } = await require("./harness")(t, port);
  const send = (...args) => daily(args, port);
  await send("status");
  for (const source of ["Muse", "Codex"]) {
    assert.equal(
      (await send(source, "Test local", "Relire " + source, 20)).created,
      1,
    );
    assert.equal((await send(source, "Second passage")).created, 0);
  }
  assert.equal((await send("status")).pending.length, 2);
  assert.equal((await call("Activities")).value.length, 0);
  assert.equal((await call("Reports", null, "test")).value.length, 0);
  await call("setImport", { source: "Muse", blocked: true });
  await assert.rejects(send("Muse", "Test"), /suspendu/);
  const browser = await launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await page.goto(root);
    await page.locator("#myWork button").first().waitFor({ timeout: 5000 });
    assert.equal(await page.locator("#myWork button").count(), 2);
    await page.locator("#myWork button").first().click();
    await page.locator("#plan").waitFor({ timeout: 3000 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
  } finally {
    await browser.close();
  }
});
