"""Tests du MCP Orkestra adapte au modele CDS reel. Backend simule."""

import json
import sys
import unittest
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from orkestra_mcp_server import OrkestraMcp, day_bounds_utc  # noqa: E402

REPORT = {
    "source": "Muse",
    "runId": "veille-pfe-20261223T170000Z-abc123",
    "date": "2026-12-23T17:00:00Z",
    "state": "success",
    "summary": "SIMULATION - rapport de test MCP.",
    "simulation": True,
    "suggestion": {"title": "Comparer les offres simulees", "duration": 45},
}


def rpc(mcp, method, params=None, msg_id=1):
    return mcp.handle_rpc({"jsonrpc": "2.0", "id": msg_id,
                           "method": method, "params": params or {}})


def call(mcp, name, arguments):
    return rpc(mcp, "tools/call", {"name": name, "arguments": arguments})


class McpTests(unittest.TestCase):
    def make_mcp(self, backend, **kwargs):
        return OrkestraMcp(cap_base_url="https://cap.invalid/odata/v4/agenda",
                           backend=backend, **kwargs)

    def test_initialize_and_tools_list(self):
        mcp = self.make_mcp(lambda *a: (200, "{}"))
        init = rpc(mcp, "initialize", {"protocolVersion": "2025-06-18"})
        self.assertEqual(init["result"]["protocolVersion"], "2025-06-18")
        tools = rpc(mcp, "tools/list")["result"]["tools"]
        self.assertEqual([t["name"] for t in tools],
                         ["orkestra_import_report",
                          "orkestra_list_daily_tasks",
                          "orkestra_create_task",
                          "orkestra_update_task_status"])
        self.assertIn("DESACTIVE", tools[3]["description"])

    def test_import_report_payload_serialized_decision_pending(self):
        seen = {}

        def backend(method, url, payload, headers):
            seen.update(method=method, url=url, body=json.loads(payload))
            return 200, json.dumps({"value": 1})

        output = call(self.make_mcp(backend), "orkestra_import_report",
                      {"report": REPORT})["result"]["structuredContent"]
        self.assertEqual(output["result"], "imported")
        self.assertEqual(output["decision"], "pending")
        self.assertTrue(seen["url"].endswith("/odata/v4/agenda/importReports"))
        self.assertIsInstance(seen["body"]["payload"], str)
        self.assertEqual(json.loads(seen["body"]["payload"]), REPORT)

    def test_import_duplicate_conflict_and_run_id_limit(self):
        mcp = self.make_mcp(lambda *a: (200, json.dumps({"value": 0})))
        output = call(mcp, "orkestra_import_report",
                      {"report": REPORT})["result"]["structuredContent"]
        self.assertEqual(output["result"], "duplicate")

        mcp = self.make_mcp(lambda *a: (409, "conflict"))
        output = call(mcp, "orkestra_import_report",
                      {"report": REPORT})["result"]["structuredContent"]
        self.assertEqual(output["result"], "conflict")

        calls = []
        mcp = self.make_mcp(lambda *a: calls.append(a) or (200, "{}"))
        response = call(mcp, "orkestra_import_report",
                        {"report": dict(REPORT, runId="a" * 101)})
        self.assertTrue(response["result"]["isError"])
        self.assertEqual(calls, [])

    def test_list_daily_tasks_activities_casablanca_day(self):
        seen = {}

        def backend(method, url, payload, headers):
            seen.update(method=method, url=url)
            return 200, json.dumps({"value": [
                {"ID": "1", "owner": "hamza", "title": "Tache du jour",
                 "startsAt": "2026-07-15T08:00:00Z", "done": False}]})

        output = call(self.make_mcp(backend), "orkestra_list_daily_tasks",
                      {"date": "2026-07-15"})["result"]["structuredContent"]
        self.assertEqual(output["timezone"], "Africa/Casablanca")
        self.assertEqual(output["date"], "2026-07-15")
        # Juillet a Casablanca = UTC+1 : journee locale 23:00Z -> 23:00Z.
        self.assertEqual(output["dayStartUtc"], "2026-07-14T23:00:00Z")
        self.assertEqual(output["dayEndUtc"], "2026-07-15T23:00:00Z")
        self.assertEqual(len(output["tasks"]), 1)
        query = urllib.parse.parse_qs(urllib.parse.urlparse(seen["url"]).query)
        self.assertIn("/Activities?", seen["url"])
        self.assertIn("startsAt", query["$filter"][0])
        self.assertIn("dueAt", query["$filter"][0])
        self.assertIn("done eq false", query["$filter"][0])
        self.assertIn("revision", query["$select"][0])

    def test_list_daily_tasks_authorization_refused(self):
        mcp = self.make_mcp(lambda *a: (403, "forbidden"))
        response = call(mcp, "orkestra_list_daily_tasks", {})
        self.assertTrue(response["result"]["isError"])
        self.assertIn("autorisations", response["result"]["content"][0]["text"])

    def test_create_task_via_report_suggestion_pending_simulation(self):
        seen = {}

        def backend(method, url, payload, headers):
            seen.update(method=method, url=url, body=json.loads(payload))
            return 200, json.dumps({"value": 1})

        output = call(self.make_mcp(backend), "orkestra_create_task",
                      {"title": "Relire les relances", "duration": 30,
                       "runId": "mcp-task-test-001", "date": REPORT["date"]}
                      )["result"]["structuredContent"]
        self.assertEqual(output["result"], "imported")
        self.assertEqual(output["decision"], "pending")
        self.assertIs(output["simulation"], True)  # simulation par defaut
        # Aucune creation directe dans Activities : action importReports.
        self.assertTrue(seen["url"].endswith("/importReports"))
        report = json.loads(seen["body"]["payload"])
        self.assertEqual(report["suggestion"],
                         {"title": "Relire les relances", "duration": 30})
        self.assertEqual(report["runId"], "mcp-task-test-001")
        self.assertLessEqual(len(report["runId"]), 100)

    def test_update_task_status_disabled_no_backend_call(self):
        calls = []
        mcp = self.make_mcp(lambda *a: calls.append(a) or (200, "{}"))
        response = call(mcp, "orkestra_update_task_status",
                        {"id": "1", "status": "done"})
        self.assertTrue(response["result"]["isError"])
        self.assertIn("desactive", response["result"]["content"][0]["text"])
        self.assertEqual(calls, [])

    def test_oauth2_client_credentials_and_401_refresh(self):
        calls = []

        def backend(method, url, payload, headers):
            calls.append((method, url, headers.get("Authorization", "")))
            if url.endswith("/oauth/token"):
                n = sum(1 for c in calls if c[1].endswith("/oauth/token"))
                return 200, json.dumps({"access_token": f"token-{n}",
                                        "expires_in": 3600})
            if headers.get("Authorization") == "Bearer token-1":
                return 401, "expired"
            return 200, json.dumps({"value": 1})

        mcp = self.make_mcp(
            backend,
            oauth_token_url="https://auth.invalid/oauth/token",
            oauth_client_id="client-id", oauth_client_secret="secret",
            oauth_scope="orkestra.ImportReports")
        output = call(mcp, "orkestra_import_report",
                      {"report": REPORT})["result"]["structuredContent"]
        self.assertEqual(output["result"], "imported")
        token_calls = [c for c in calls if c[1].endswith("/oauth/token")]
        self.assertEqual(len(token_calls), 2)  # initial + refresh sur 401
        self.assertTrue(token_calls[0][2].startswith("Basic "))
        # Le secret ne doit apparaitre dans aucune URL.
        self.assertTrue(all("secret" not in c[1] for c in calls))

    def test_day_bounds_utc(self):
        day, start, end = day_bounds_utc("2026-07-15", "Africa/Casablanca")
        self.assertEqual((day, start, end),
                         ("2026-07-15", "2026-07-14T23:00:00Z",
                          "2026-07-15T23:00:00Z"))

    def test_unknown_tool_and_method(self):
        mcp = self.make_mcp(lambda *a: (200, "{}"))
        self.assertTrue(call(mcp, "inconnu", {})["result"]["isError"])
        self.assertEqual(rpc(mcp, "methode/inconnue")["error"]["code"], -32601)
        self.assertIsNone(mcp.handle_rpc(
            {"jsonrpc": "2.0", "method": "notifications/initialized"}))


if __name__ == "__main__":
    unittest.main()
