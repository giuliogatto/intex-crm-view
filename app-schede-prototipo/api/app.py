"""schede-api: backend della PWA Schede Prototipo.

Condivide database, tabella users e firma dei token con intex-api: i moduli
auth / database / audit sono importati da ../backend (montato in /intex-backend).
"""

import json
import logging
from pathlib import Path

from bottle import BaseRequest, Bottle, HTTPResponse, request, response

from auth import authenticate_user, create_token, get_current_user
from audit import log_login
from database import DatabasePool

from schede_lookup import register_lookup_routes
from schede_routes import register_schede_routes

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("schede-api")

BaseRequest.MEMFILE_MAX = 30 * 1024 * 1024

MIGRATION_FILE = Path(__file__).resolve().parent / "migrations" / "create-schede-prototipo.sql"

app = Bottle()
db_pool = DatabasePool()

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Origin, Accept, Content-Type, X-Requested-With, Authorization",
    "Access-Control-Max-Age": "86400",
}

PUBLIC_PATHS = {"/health", "/api/auth/login"}


def apply_migration():
    conn = db_pool.get_conn()
    cursor = conn.cursor()
    try:
        cursor.execute(MIGRATION_FILE.read_text(encoding="utf-8"))
        conn.commit()
        logger.info("Migration %s applicata", MIGRATION_FILE.name)
    except Exception:
        conn.rollback()
        logger.exception("Migration %s fallita", MIGRATION_FILE.name)
    finally:
        cursor.close()
        db_pool.release_conn(conn)


def _json_error(status, message):
    return HTTPResponse(
        status=status,
        body=json.dumps({"error": message}),
        headers={"Content-Type": "application/json", **CORS_HEADERS},
    )


@app.hook("after_request")
def enable_cors():
    for key, value in CORS_HEADERS.items():
        response.headers[key] = value


@app.hook("before_request")
def require_auth():
    if request.method == "OPTIONS" or request.path in PUBLIC_PATHS:
        return
    if request.path.startswith("/api/"):
        user = get_current_user(db_pool)
        if not user:
            raise _json_error(401, "Autenticazione richiesta")
        request.environ["intex.user"] = user


@app.route("/<:re:.*>", method="OPTIONS")
def options_handler():
    return {}


@app.route("/health")
def health():
    return {"status": "ok"}


@app.route("/api/auth/login", method="POST")
def auth_login():
    data = request.json or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    if not username or not password:
        response.status = 400
        return {"error": "Username e password obbligatori"}

    user = authenticate_user(db_pool, username, password)
    if not user:
        log_login(db_pool, user_id=None, username=username, success=False)
        response.status = 401
        return {"error": "Username o password non validi"}

    log_login(db_pool, user_id=user["id"], username=user["username"], success=True, role=user["role"])
    return {
        "token": create_token(user["id"], user["username"], user["role"]),
        "user": user,
    }


@app.route("/api/auth/me", method="GET")
def auth_me():
    return {"user": request.environ["intex.user"]}


register_lookup_routes(app, db_pool)
register_schede_routes(app, db_pool)
apply_migration()
