"""
Simple backend server for Painel Guias
====================================

This module implements a minimal HTTP server that persists the application
state in a SQLite database. The front‑end running in the browser can call
the API endpoints exposed by this server to retrieve and update the entire
application state.

The design is intentionally simple: the state is stored as a single JSON
blob in a table called `app_state`. Only one row (with id=1) is used,
making it easy to fetch and update the state. You can extend this
implementation to support per‑user or multi‑tenant storage by adding
authentication and additional columns.

Usage:
  python server.py --port 3000

By default the server listens on port 3000. It serves the `/api/state`
endpoint for GET and POST requests and delegates any other request to
`SimpleHTTPRequestHandler`, which will serve static files from the current
directory. After building the Vite project (`npm run build`), you can copy
the `dist` folder into this directory and use the same server to host the
static assets and API.

This file uses only the Python standard library and does not require any
external dependencies. The SQLite database is created automatically on
startup if it does not already exist.
"""

import json
import os
import sqlite3
from http.server import SimpleHTTPRequestHandler, HTTPServer
from functools import partial
import argparse

# Path to SQLite database. It will be created in the same directory as this file.
DB_PATH = os.path.join(os.path.dirname(__file__), "database.sqlite")

def init_db():
    """Initialise the database and ensure a default row exists."""
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY, state TEXT)")
    cur.execute("SELECT id FROM app_state WHERE id = 1")
    if cur.fetchone() is None:
        # Initialise with an empty JSON object
        cur.execute("INSERT INTO app_state (id, state) VALUES (1, ?)", [json.dumps({})])
    conn.commit()
    conn.close()

class AppHandler(SimpleHTTPRequestHandler):
    """Custom request handler that serves the API and static files."""

    def _send_json(self, data, status=200):
        """Helper to send a JSON response."""
        payload = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        # Serve the API endpoint
        if self.path == "/api/state":
            conn = sqlite3.connect(DB_PATH)
            cur = conn.cursor()
            cur.execute("SELECT state FROM app_state WHERE id = 1")
            row = cur.fetchone()
            conn.close()
            state_json = row[0] if row else None
            state = None
            if state_json:
                try:
                    state = json.loads(state_json)
                except Exception:
                    state = None
            self._send_json({"state": state})
        elif self.path.startswith("/api"):
            # Unknown API endpoint
            self._send_json({"error": "Not Found"}, status=404)
        else:
            # Delegate to static file handler (serves files from current directory)
            super().do_GET()

    def do_POST(self):
        # Only /api/state accepts POST requests
        if self.path == "/api/state":
            try:
                length = int(self.headers.get("Content-Length", 0))
            except (TypeError, ValueError):
                length = 0
            body = self.rfile.read(length)
            try:
                data = json.loads(body or b"{}")
            except Exception:
                data = {}
            state = data.get("state")
            if state is None:
                self._send_json({"error": "Missing state"}, status=400)
                return
            # Persist the new state
            try:
                state_str = json.dumps(state)
                conn = sqlite3.connect(DB_PATH)
                cur = conn.cursor()
                cur.execute("UPDATE app_state SET state = ? WHERE id = 1", [state_str])
                conn.commit()
                conn.close()
            except Exception:
                self._send_json({"error": "Database error"}, status=500)
                return
            self._send_json({"status": "ok"})
        else:
            self._send_json({"error": "Not Found"}, status=404)


def run_server(port=3000, directory=None):
    """Run the HTTP server on the given port and optional directory."""
    init_db()
    handler_class = partial(AppHandler, directory=directory)
    with HTTPServer(("", port), handler_class) as httpd:
        print(f"Server listening on port {port}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Painel Guias backend server")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", 3000)), help="Port to listen on")
    parser.add_argument("--dir", type=str, default=".", help="Directory to serve static files from")
    args = parser.parse_args()
    run_server(port=args.port, directory=args.dir)