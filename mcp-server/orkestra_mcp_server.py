#!/usr/bin/env python3
"""Local MCP pilot for simulated Muse reports. See README.md for setup and limits."""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer

from typing import Any, Callable, Optional
from zoneinfo import ZoneInfo

import hmac
import base64
from jsonschema import Draft202012Validator

PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"]
ACTIVITY_FIELDS = ("ID,owner,title,startsAt,endsAt,locked,priority,"
                   "dueAt,done,revision")

TOOLS = [
    {
        "name": "orkestra_import_report",
        "description": (
            "Importe un rapport d'automatisation Muse dans Orkestra AI via "
            "l'action CAP importReports (payload JSON serialise). La "
            "suggestion devient une decision pending a valider par Hamza. "
            "Retourne imported (value=1), duplicate (value=0, idempotence "
            "runId) ou conflict (409, verification manuelle)."
        ),
        "inputSchema": {
            "type": "object", "additionalProperties": False,
            "required": ["report"],
            "properties": {"report": {
                "type": "object", "additionalProperties": False,
                "required": ["source", "runId", "date", "state",
                             "summary", "simulation"],
                "properties": {
                    "source": {"type": "string", "const": "Muse"},
                    "runId": {"type": "string", "maxLength": 100},
                    "date": {"type": "string"},
                    "state": {"type": "string",
                              "enum": ["success", "partial", "error"]},
                    "summary": {"type": "string", "maxLength": 1500},
                    "simulation": {"type": "boolean"},
                    "suggestion": {
                        "type": "object", "additionalProperties": False,
                        "required": ["title", "duration"],
                        "properties": {
                            "title": {"type": "string", "maxLength": 90},
                            "duration": {"type": "integer",
                                         "minimum": 1, "maximum": 1440},
                        },
                    },
                },
            }},
        },
    },
    {
        "name": "orkestra_list_daily_tasks",
        "description": (
            "Liste les Activities du jour (startsAt ou dueAt dans la "
            "journee Africa/Casablanca), lecture seule, sous reserve des "
            "autorisations CAP. Sert au point quotidien de 8 h."
        ),
        "inputSchema": {
            "type": "object", "additionalProperties": False,
            "properties": {
                "date": {"type": "string",
                         "description": "Jour YYYY-MM-DD, defaut aujourd'hui a Casablanca."},
                "includeDone": {"type": "boolean", "default": False},
                "top": {"type": "integer", "minimum": 1, "maximum": 100},
            },
        },
    },
    {
        "name": "orkestra_create_task",
        "description": (
            "Propose une tache quotidienne a Hamza via un rapport contenant "
            "une suggestion (action importReports). Decision initiale "
            "pending : Hamza valide, termine ou refuse lui-meme. Aucune "
            "creation directe dans Activities (entite en lecture seule)."
        ),
        "inputSchema": {
            "type": "object", "additionalProperties": False,
            "required": ["title", "duration", "runId", "date"],
            "properties": {
                "title": {"type": "string", "maxLength": 90},
                "duration": {"type": "integer", "minimum": 1, "maximum": 1440},
                "summary": {"type": "string", "maxLength": 1500},
                "date": {"type": "string", "description": "UTC ISO 8601, identique au renvoi"},
                "runId": {"type": "string", "maxLength": 100,
                          "description": "Idempotence : reutiliser le meme runId au renvoi."},
                "simulation": {"type": "boolean", "default": True},
            },
        },
    },
    {
        "name": "orkestra_update_task_status",
        "description": (
            "DESACTIVE : Hamza valide, termine ou refuse personnellement "
            "ses taches dans Orkestra AI. Ne pas utiliser."
        ),
        "inputSchema": {
            "type": "object", "additionalProperties": False,
            "required": ["id", "status"],
            "properties": {
                "id": {"type": "string"},
                "status": {"type": "string"},
            },
        },
    },
]

BackendTransport = Callable[[str, str, Optional[bytes], dict], tuple]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def _urllib_backend(method: str, url: str, payload: Optional[bytes],
                    headers: dict) -> tuple:
    request = urllib.request.Request(url, data=payload, headers=headers,
                                     method=method)
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open(request, timeout=10) as response:
            return response.status, response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RuntimeError(f"backend CAP injoignable : {exc}") from exc


def day_bounds_utc(date_str: Optional[str], tz_name: str) -> tuple:
    """Bornes UTC [debut, fin) de la journee locale demandee."""
    tz = ZoneInfo(tz_name)
    if date_str:
        day = datetime.strptime(date_str, "%Y-%m-%d").date()
    else:
        day = datetime.now(tz).date()
    start = datetime(day.year, day.month, day.day, tzinfo=tz)
    end = start + timedelta(days=1)
    fmt = "%Y-%m-%dT%H:%M:%SZ"
    return (day.isoformat(),
            start.astimezone(timezone.utc).strftime(fmt),
            end.astimezone(timezone.utc).strftime(fmt))


class OrkestraMcp:
    def __init__(self, cap_base_url: str = "", cap_bearer: str = "",
                 oauth_token_url: str = "", oauth_client_id: str = "",
                 oauth_client_secret: str = "", oauth_scope: str = "",
                 tz_name: str = "",
                 backend: Optional[BackendTransport] = None):
        env = os.environ.get
        self.cap_base_url = (cap_base_url or
                             env("ORKESTRA_CAP_BASE_URL", "")).rstrip("/")
        self.cap_bearer = cap_bearer or env("ORKESTRA_CAP_BEARER", "")
        self.oauth_token_url = oauth_token_url or env(
            "ORKESTRA_CAP_OAUTH_TOKEN_URL", "")
        self.oauth_client_id = oauth_client_id or env(
            "ORKESTRA_CAP_OAUTH_CLIENT_ID", "")
        self.oauth_client_secret = oauth_client_secret or env(
            "ORKESTRA_CAP_OAUTH_CLIENT_SECRET", "")
        self.oauth_scope = oauth_scope or env("ORKESTRA_CAP_OAUTH_SCOPE", "")
        self.tz_name = tz_name or env("ORKESTRA_TIMEZONE", "Africa/Casablanca")
        self.backend = backend or _urllib_backend
        self._token: Optional[str] = None
        self._token_expires_at = 0.0

    # -- OAuth2 client credentials MCP -> CAP ----------------------------
    def _access_token(self, force_refresh: bool = False) -> Optional[str]:
        if not self.oauth_token_url:
            return self.cap_bearer or None
        if (not force_refresh and self._token
                and time.time() < self._token_expires_at - 30):
            return self._token
        if not self.oauth_client_id or not self.oauth_client_secret:
            raise RuntimeError(
                "OAuth2 CAP configure sans client_id/secret dans "
                "l'environnement BTP.")
        form = {"grant_type": "client_credentials"}
        if self.oauth_scope:
            form["scope"] = self.oauth_scope
        import base64
        basic = base64.b64encode(
            f"{self.oauth_client_id}:{self.oauth_client_secret}"
            .encode()).decode()
        status, text = self.backend(
            "POST", self.oauth_token_url,
            urllib.parse.urlencode(form).encode(),
            {"Content-Type": "application/x-www-form-urlencoded",
             "Accept": "application/json",
             "Authorization": f"Basic {basic}"})
        if status != 200:
            raise RuntimeError(f"jeton OAuth2 CAP refuse (HTTP {status})")
        data = json.loads(text)
        self._token = data["access_token"]
        self._token_expires_at = time.time() + int(data.get("expires_in", 3600))
        return self._token

    def _cap(self, method: str, path: str, body: Optional[dict] = None) -> tuple:
        if not self.cap_base_url:
            raise RuntimeError(
                "ORKESTRA_CAP_BASE_URL manquante : racine du service agenda "
                "attendue, ex. https://.../odata/v4/agenda")
        payload = (json.dumps(body, ensure_ascii=False).encode("utf-8")
                   if body is not None else None)
        for attempt in (1, 2):
            headers = {"Content-Type": "application/json",
                       "Accept": "application/json",
                       "OData-Version": "4.0", "OData-MaxVersion": "4.0"}
            token = self._access_token(force_refresh=(attempt == 2))
            if token:
                headers["Authorization"] = f"Bearer {token}"
            status, text = self.backend(method, self.cap_base_url + path,
                                        payload, headers)
            if status == 401 and self.oauth_token_url and attempt == 1:
                self._token = None
                continue  # jeton frais, meme requete, meme runId
            return status, text
        return status, text  # pragma: no cover

    # -- outils ----------------------------------------------------------
    def _import_report(self, report: dict) -> dict:
        if report["simulation"] is not True:
            raise ValueError("Pilote réservé aux simulations Muse.")
        if not report["runId"].strip() or not report["summary"].strip():
            raise ValueError("Identifiant et résumé obligatoires.")
        body = {"payload": json.dumps(report, ensure_ascii=False)}
        status, text = self._cap("POST", "/importReports", body)
        if status == 409:
            return {"result": "conflict", "runId": report["runId"],
                    "httpStatus": 409,
                    "message": "Conflit de contenu : verification manuelle requise."}
        if status != 200:
            raise RuntimeError(f"importReports HTTP {status}")
        value = json.loads(text).get("value")
        decision = "pending" if report.get("suggestion") else None
        if value == 1:
            return {"result": "imported", "runId": report["runId"],
                    "value": 1, "decision": decision}
        if value == 0:
            return {"result": "duplicate", "runId": report["runId"],
                    "value": 0}
        raise RuntimeError(f"reponse importReports inattendue : value={value!r}")

    def call_tool(self, name: str, arguments: dict) -> dict:
        for tool in TOOLS:
            if tool["name"] == name and not Draft202012Validator(tool["inputSchema"]).is_valid(arguments):
                raise ValueError("Arguments non conformes au schéma MCP.")
        if name == "orkestra_import_report":
            return self._import_report(arguments.get("report"))

        if name == "orkestra_list_daily_tasks":
            day, start, end = day_bounds_utc(arguments.get("date"),
                                             self.tz_name)
            filt = (f"((startsAt ge {start} and startsAt lt {end}) or "
                    f"(dueAt ge {start} and dueAt lt {end}))")
            if not arguments.get("includeDone"):
                filt += " and done eq false"
            query = urllib.parse.urlencode({
                "$select": ACTIVITY_FIELDS,
                "$filter": filt,
                "$orderby": "startsAt asc,priority asc",
                "$top": int(arguments.get("top", 50)),
            }, quote_via=urllib.parse.quote, safe="$")
            status, text = self._cap("GET", f"/Activities?{query}")
            if status in (401, 403):
                raise RuntimeError(
                    f"Activities refuse (HTTP {status}) : autorisations "
                    "CAP/XSUAA insuffisantes pour lire les taches.")
            if status != 200:
                raise RuntimeError(f"Activities HTTP {status}")
            return {"date": day, "timezone": self.tz_name,
                    "dayStartUtc": start, "dayEndUtc": end,
                    "tasks": json.loads(text).get("value", [])}

        if name == "orkestra_create_task":
            run_id = arguments["runId"]
            report = {
                "source": "Muse",
                "runId": run_id,
                "date": arguments["date"],
                "state": "success",
                "summary": arguments.get("summary") or (
                    "Tache proposee a Hamza via le MCP Orkestra AI, "
                    "decision pending : validation personnelle requise."),
                "simulation": bool(arguments.get("simulation", True)),
                "suggestion": {"title": arguments["title"],
                               "duration": arguments["duration"]},
            }
            outcome = self._import_report(report)
            return {**outcome,
                    "simulation": report["simulation"]}

        if name == "orkestra_update_task_status":
            raise ValueError(
                "Outil desactive : Hamza valide, termine ou refuse "
                "personnellement ses taches dans Orkestra AI.")

        raise ValueError(f"outil inconnu : {name}")

    # -- JSON-RPC MCP ----------------------------------------------------
    def handle_rpc(self, message: dict) -> Optional[dict]:
        method = message.get("method", "")
        msg_id = message.get("id")
        if method.startswith("notifications/"):
            return None
        try:
            if method == "initialize":
                requested = (message.get("params") or {}).get("protocolVersion")
                version = (requested if requested in PROTOCOL_VERSIONS
                           else PROTOCOL_VERSIONS[0])
                result = {"protocolVersion": version,
                          "capabilities": {"tools": {}},
                          "serverInfo": {"name": "orkestra-ai-mcp",
                                         "version": "0.2.0"}}
            elif method == "ping":
                result = {}
            elif method == "tools/list":
                result = {"tools": TOOLS}
            elif method == "tools/call":
                params = message.get("params") or {}
                output = self.call_tool(params.get("name", ""),
                                        params.get("arguments") or {})
                result = {"content": [{"type": "text",
                                       "text": json.dumps(output,
                                                          ensure_ascii=False)}],
                          "structuredContent": output, "isError": False}
            else:
                return {"jsonrpc": "2.0", "id": msg_id,
                        "error": {"code": -32601,
                                  "message": f"methode inconnue : {method}"}}
        except Exception as exc:
            if method == "tools/call":
                result = {"content": [{"type": "text", "text": str(exc)}],
                          "isError": True}
            else:
                return {"jsonrpc": "2.0", "id": msg_id,
                        "error": {"code": -32603, "message": str(exc)}}
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}


def make_handler(mcp: OrkestraMcp, api_key: str):
    if len(api_key.strip()) < 32:
        raise ValueError("Clé MCP aléatoire de 32 caractères minimum requise.")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_error(405)


        def log_message(self, *args):
            pass

        def do_POST(self):
            if self.path.rstrip("/") not in ("", "/mcp"):
                return self._send(404, {"error": "POST /mcp attendu"})
            if api_key:
                given = (self.headers.get("X-Api-Key") or
                         (self.headers.get("Authorization") or "")
                         .removeprefix("Bearer ").strip())
                if not hmac.compare_digest(given.encode(), api_key.encode()):
                    return self._send(401, {"error": "cle API MCP invalide"})
            if self.headers.get("Origin"):
                return self._send(403, {"error": "Client serveur uniquement"})
            self.connection.settimeout(10)
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if not 0 < length <= 65536:
                return self._send(400, {"error": "Taille invalide"})
            try:
                message = json.loads(self.rfile.read(length) or b"{}")
            except (ValueError, UnicodeError):
                return self._send(400, {"error": "JSON invalide"})
            if not isinstance(message, dict) or message.get("jsonrpc") != "2.0" or not isinstance(message.get("method"), str):
                return self._send(400, {"error": "JSON-RPC invalide"})
            response = mcp.handle_rpc(message)
            if response is None:
                self.send_response(202)
                self.end_headers()
                return
            self._send(200, response)

        def _send(self, status: int, body: dict):
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    return Handler


def local_pilot(port):
    base = f"http://127.0.0.1:{int(port)}/odata/v4/agenda"
    def transport(method, url, payload, headers):
        if not url.startswith(base + "/"):
            raise ValueError("Destination interdite")
        headers["Authorization"] = "Basic " + base64.b64encode(b"pilot:local-simulation").decode()
        return _urllib_backend(method, url, payload, headers)
    client = OrkestraMcp(cap_base_url=base, backend=transport)
    client.oauth_token_url = client.cap_bearer = ""
    return client


def main() -> int:
    port = int(os.environ.get("ORKESTRA_MCP_PORT", "8765"))
    local = os.environ.get("ORK_LOCAL_CAP_PORT")
    mcp = local_pilot(local) if local else OrkestraMcp()
    if not local and not (mcp.cap_base_url.startswith("https://") and
                          (mcp.oauth_token_url.startswith("https://") if mcp.oauth_token_url else mcp.cap_bearer)):
        raise ValueError("Configuration HTTPS CAP requise")
    api_key = os.environ.get("ORKESTRA_MCP_API_KEY", "")
    server = HTTPServer(("127.0.0.1", port), make_handler(mcp, api_key))
    print(f"Orkestra MCP local, port {port} (POST /mcp)")
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
