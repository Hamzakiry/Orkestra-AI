"""Contrôle local réservé à la version du prototype examinée le 21 décembre."""
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile
from datetime import timedelta

oauth = os.getenv("ORK_OAUTH_TEST") == "1"
if oauth:
    archive = Path.home() / "Downloads" / "orkestra-prototype-odata-v4-oauth2-btp.zip"
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == "92e7828ea35243928274999dada63805168e402f47fd6452e86aaec463f02bcf"
else:
    archive = Path.home() / "Downloads" / "orkestra-prototype-odata-v4-runid100.zip"
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == "768ed73816c8976c665dd73bd82cbd09358f2f40b444a025f7edd8f26a54a9db"
port = 45107
route = "/odata/v4/agenda/importReports"
root = f"http://127.0.0.1:{port}/odata/v4/agenda"


def local_only(event, args):
    if event == "socket.connect" and args[1] != ("127.0.0.1", port):
        raise PermissionError("Transport hors test interdit")


sys.addaudithook(local_only)
for name in list(os.environ):
    if name.startswith("ORKESTRA_"):
        del os.environ[name]


def post(body, headers):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    auth = "Basic " + base64.b64encode(b"hamza:demo1").decode()
    try:
        conn.request("POST", route, body, {**headers, "Authorization": auth})
        response = conn.getresponse()
        return response.status, response.read().decode()
    finally:
        conn.close()


with tempfile.TemporaryDirectory() as workspace:
    tmp = Path(workspace)
    with zipfile.ZipFile(archive) as z:
        sample = json.loads(z.read("orkestra/config.example.json"))
        assert sample["transport_mode"] == "odata_v4"
        assert sample["api_url"].endswith("/odata/v4/agenda")
        assert sample["odata_action"] == "importReports" and sample["send_enabled"] is False
        schema = json.loads(z.read("orkestra/schema/report.schema.json"))
        assert schema["properties"]["runId"]["maxLength"] == 100
        for filename in ("orkestra_report.py", "tests/test_orkestra_report.py"):
            (tmp / Path(filename).name).write_bytes(z.read("orkestra/" + filename))
        example = json.loads(z.read("orkestra/examples/odata-importReports-request.example.json"))
        reports = [json.loads(z.read(n)) for n in sorted(z.namelist())
                   if n.startswith("orkestra/reports/") and n.endswith(".json")]
    sys.path.insert(0, str(tmp))
    import orkestra_report as muse
    import test_orkestra_report as suite

    check = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromModule(suite))
    assert check.wasSuccessful() and check.testsRun == (30 if oauth else 26)
    assert len(reports) == 3 and json.loads(example["payload"]) == reports[0]
    assert all(r["simulation"] is True and r["source"] == "Muse" for r in reports)
    config = dict(sample, api_url=root, send_enabled=True, auth_mode="none")
    frames = []

    def transport(url, body, headers, timeout):
        assert url == root + "/importReports"
        assert headers["OData-Version"] == headers["OData-MaxVersion"] == "4.0"
        payload = json.loads(body)["payload"]
        assert isinstance(payload, str)
        assert json.loads(payload)["runId"] == headers["Idempotency-Key"]
        frames.append(body)
        return post(body, headers)

    for name, data, outcome, code, value, target in [
        ("first", reports, "imported", 200, 1, "sent"),
        ("again", reports, "duplicate", 200, 0, "sent"),
        ("changed", [dict(reports[0], summary="SIMULATION - résumé changé")], "conflict", 409, None, "conflict"),
    ]:
        folder = tmp / name
        for report in data:
            muse.enqueue(report, folder)
        results = muse.send_pending(config, folder, transport=transport)
        print(name, [(x["http_status"], x["odata_value"], x["result"]) for x in results])
        assert len(results) == len(data)
        for result in results:
            assert (result["result"], result["http_status"], result["odata_value"]) == (outcome, code, value)
            assert (folder / "outbox" / target / (result["runId"] + ".json")).exists()
        assert muse.send_pending(config, folder, transport=transport) == []

    # Perte de la réponse après une vraie écriture dans la base temporaire.
    def lost(*args):
        status, body = transport(*args)
        assert status == 200 and json.loads(body)["value"] == 1
        raise muse.TransportError("Réponse perdue après écriture")

    extra = dict(reports[0], runId="test-reprise-20261221")
    folder = tmp / "lost"
    muse.enqueue(extra, folder)
    now = muse.utc_now()
    assert muse.send_pending(config, folder, transport=lost, now=now)[0]["result"] == "retry"
    assert muse.send_pending(config, folder, transport=transport, now=now+timedelta(seconds=61))[0]["result"] == "duplicate"
    assert frames[-2] == frames[-1]
    print("Reprise identique après perte de réponse : OK")

    generated = muse.make_run_id("x"*300)
    assert len(generated) == 100
    boundary = dict(reports[0], runId=generated)
    assert not muse.validate_report(boundary)
    for expected in (1, 0):
        status, body = transport(*muse.build_request(boundary, config), 5)
        assert status == 200 and json.loads(body)["value"] == expected
    print("100 caractères : import puis doublon validés")
    long_id = dict(reports[0], runId=generated+"x")
    assert any("100" in error for error in muse.validate_report(long_id))
    # Envoi négatif direct au service local pour tester aussi le contrôle CAP.
    status, body = transport(*muse.build_request(long_id, config), 5)
    assert status == 400
    print("101 caractères : refus par Muse et CAP (HTTP 400)")

    for payload in (reports[0], json.dumps(reports)):
        status, body = post(json.dumps({"payload": payload}).encode(), {"Content-Type": "application/json"})
        print(type(payload).__name__, status, body[:130])
        if isinstance(payload, dict):
            assert status == 400
        else:
            assert status == 200 and json.loads(body)["value"] == 0

