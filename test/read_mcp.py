"""Lecture limitée aux données du serveur temporaire du test sprint10."""
import sys
import base64
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mcp-server"))
from orkestra_mcp_server import local_pilot, _urllib_backend

def read_only(method, url, payload, headers):
    if method != "GET" or not url.startswith("http://127.0.0.1:45136/odata/v4/agenda/Activities?"):
        raise ValueError("Destination de test invalide")
    headers["Authorization"] = "Basic " + base64.b64encode(b"hamza:demo1").decode()
    return _urllib_backend(method, url, payload, headers)

client = local_pilot(45136)
client.backend = read_only
client.tz_name = "Africa/Casablanca"
for include, expected in [(False, 2), (True, 3)]:
    result = client.call_tool("orkestra_list_daily_tasks", {"date": "2026-12-23", "includeDone": include})
    assert len(result["tasks"]) == expected
    assert result["tasks"][0]["title"] == "Échéance du jour"
