# Orkestra MCP · Local simulation pilot

The Python server translates JSON-RPC tool calls to OData V4. Run the following from the repository root with Node dependencies installed and Chrome available for browser tests.

~~~sh
python -m pip install -r mcp-server/requirements.txt
python -B -m unittest discover -s mcp-server/tests
node --test test/sprint10.test.js
~~~

The integration test generates a temporary API key and starts isolated loopback servers on ports 45136 and 45137. It never uses the personal agenda.

| Tool | Pilot behavior |
| --- | --- |
| orkestra_import_report | Accepts one simulated Muse report. Sends the serialized report to importReports. |
| orkestra_create_task | Creates a pending suggestion. Preserve runId, date and content on every retry. |
| orkestra_list_daily_tasks | The import role receives HTTP 403. A separate authorized test fixture verifies the Casablanca date filter. |
| orkestra_update_task_status | Disabled. The user makes decisions in Orkestra. |

Example arguments for orkestra_create_task

~~~json
{
  "runId": "demo-review-01",
  "date": "2027-01-12T07:00:00Z",
  "title": "Comparer les offres de stage SAP",
  "duration": 30,
  "simulation": true
}
~~~

The local pilot requires ORKESTRA_MCP_API_KEY and ORK_LOCAL_CAP_PORT. Use the isolated test above. Do not publish credentials or expose this development server. A live Muse account, HTTPS endpoint and SAP BTP environment are outside the test.
