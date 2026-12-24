const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn, execFile } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const harness = require("./harness");
test("Sprint 10 · MCP HTTP et CAP SQLite isolé", async (t) => {
  const port = 45136,
    key = randomBytes(32).toString("hex");
  const { call } = await harness(t, port);
  const env = {
    ...process.env,
    ORK_LOCAL_CAP_PORT: String(port),
    ORKESTRA_MCP_PORT: "45137",
    ORKESTRA_MCP_API_KEY: key,
  };
  const server = spawn(
    "python",
    ["-B", "-u", "mcp-server/orkestra_mcp_server.py"],
    { env },
  );
  t.after(async () => {
    if (server.exitCode === null) {
      const end = once(server, "exit");
      server.kill();
      await end;
    }
  });
  server.stderr.pipe(process.stderr);
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("MCP arrêté");
    }),
    new Promise((_, reject) =>
      setTimeout(() => reject(Error("MCP hors délai")), 15000).unref(),
    ),
  ]);
  async function rpc(method, params = {}, token = key, status = 200) {
    const res = await fetch("http://127.0.0.1:45137/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": token },
      body: JSON.stringify({ jsonrpc: "2.0", method, params, id: 1 }),
    });
    assert.equal(res.status, status);
    return (await res.json()).result;
  }
  const tool = (name, args) =>
    rpc("tools/call", { name: "orkestra_" + name, arguments: args });
  await rpc("tools/list", {}, "", 401);
  assert.equal((await rpc("initialize")).serverInfo.name, "orkestra-ai-mcp");
  assert.equal((await rpc("tools/list")).tools.length, 4);
  const date = "2026-12-23T07:00:00Z";
  const report = {
    source: "Muse",
    runId: "a".repeat(100),
    date,
    state: "success",
    summary: "SIMULATION · Vérification",
    simulation: true,
  };
  const send = (overrides) =>
    tool("import_report", { report: { ...report, ...overrides } });
  assert.equal((await send()).structuredContent.result, "imported");
  assert.equal((await send()).structuredContent.result, "duplicate");
  assert.equal(
    (await send({ summary: "Autre" })).structuredContent.result,
    "conflict",
  );
  for (const patch of [
    { runId: "z".repeat(101) },
    { source: "Codex" },
    { simulation: false },
  ])
    assert.equal((await send(patch)).isError, true);
  const job = {
    date,
    title: "Relire les offres",
    duration: 30,
    runId: "test-task",
  };
  const proposal = (overrides) => tool("create_task", { ...job, ...overrides });
  assert.equal((await proposal()).structuredContent.decision, "pending");
  assert.deepEqual((await proposal()).structuredContent, {
    result: "duplicate",
    runId: job.runId,
    value: 0,
    simulation: true,
  });
  assert.equal(
    (await proposal({ duration: 40 })).structuredContent.result,
    "conflict",
  );
  assert.equal((await proposal({ date: undefined })).isError, true);
  const reports = (await call("Reports")).value;
  assert.equal(reports.length, 2);
  const suggestion = reports.find((r) => r.runId === job.runId);
  assert.equal(suggestion.decision, "pending");
  assert.equal(
    (await tool("update_task_status", { id: suggestion.ID, status: "done" }))
      .isError,
    true,
  );
  assert.equal((await call("Activities")).value.length, 0);
  assert.equal((await call("Reports", null, "test")).value.length, 0);
  const read = await tool("list_daily_tasks", { date: "2026-12-23" });
  assert.match(read.content[0].text, /403/);
  const slot = {
    day: "2026-12-23",
    time: "10:00",
    title: "Action du jour",
    duration: 30,
    locked: false,
    done: false,
    priority: 2,
  };
  await call("save", slot);
  await call("save", { ...slot, time: "11:00", done: true });
  await call("save", {
    ...slot,
    day: "2026-12-22",
    title: "Échéance du jour",
    dueAt: "2026-12-23T11:00:00Z",
  });
  await call("save", { ...slot, day: "2026-12-24" });
  await require("node:util").promisify(execFile)("python", ["-B", "test/read_mcp.py"]);
  await call("setImport", { source: "Muse", blocked: true });
  assert.equal((await send({ runId: "pause" })).isError, true);
  assert.equal((await call("Receipts")).value.length, 2);
});
