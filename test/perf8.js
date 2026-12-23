const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os");
test("100 activités et 20 navigations par largeur", async (t) => {
  const { root, call, launch } = await require("./harness")(t, 45114);
  const browser = await launch();
  const report = {
    node: process.version,
    cpu: os.cpus()[0].model,
    ramGiB: (os.totalmem() / 2 ** 30).toFixed(1),
    platform: os.platform(),
    release: os.release(),
    chrome: browser.version(),
    runs: [],
  };
  const today = require("moment-timezone")
    .tz("Africa/Casablanca")
    .startOf("day");
  for (let i = 0; i < 100; i++) {
    await call("save", {
      day: today
        .clone()
        .add(Math.floor(i / 10), "days")
        .format("YYYY-MM-DD"),
      title: "Activité " + (i + 1),
      time: String(8 + (i % 10)).padStart(2, "0") + ":00",
      duration: 30,
      done: i % 3 === 0,
      locked: false,
    });
  }
  assert.equal((await call("Activities")).value.length, 100);
  for (const width of [1440, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: 900 },
      hasTouch: width === 390,
    });
    await p.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (
          document.querySelectorAll("#list .row").length === 10 &&
          document.querySelector("#morning h2") &&
          document.querySelectorAll("#week button").length === 7
        ) {
          observer.disconnect();
          requestAnimationFrame(() =>
            requestAnimationFrame(() => (window.readyMs = performance.now())),
          );
        }
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    const samples = [];
    for (let i = 0; i < 20; i++) {
      await p.goto(root, { waitUntil: "domcontentloaded" });
      await p.waitForFunction(() => window.readyMs > 0, null, {
        timeout: 10000,
      });
      assert.equal(await p.evaluate(() => tasks.length), 100);
      samples.push(Math.round(await p.evaluate(() => window.readyMs)));
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const result = {
      width,
      median: (sorted[9] + sorted[10]) / 2,
      p95: sorted[18],
      max: sorted[19],
      samples,
    };
    report.runs.push(result);
    console.log(result);
    await p.close();
  }
  fs.writeFileSync("Sprint8-mesures.json", JSON.stringify(report, null, 2));
});
