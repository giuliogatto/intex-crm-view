"""CRUD schede prototipo con versioning, fasi e foto."""

import json
import os
import re
import uuid
from datetime import date, datetime
from pathlib import Path

from bottle import HTTPResponse, request, response, static_file
from PIL import Image, ImageOps

from db_utils import db_cursor, fetch_dicts, normalize_text

FOTO_DIR = Path(os.getenv("SCHEDE_FOTO_DIR", "/data/schede-foto"))
FOTO_MAX_SIDE = 2560
THUMB_MAX_SIDE = 480

STATI = ("ricetta", "prototipo", "approvato", "campionario", "produzione", "annullato")
TIPI_FOTO = ("riferimento", "ricetta", "prototipo", "campionario", "altro")

EDITABLE_FIELDS = (
    "data_scheda",
    "codice_archiviazione",
    "codice_cliente",
    "ragione_sociale",
    "codice_articolo",
    "ds_articolo",
    "tessuto",
    "descrizione",
    "codice_stagione",
    "stato",
    "codice_ciclo_gestionale",
    "note",
)

SCHEDA_COLUMNS = (
    "id, codice_ciclo_interno, progressivo, revisione, codice_archiviazione, data_scheda, "
    "codice_cliente, ragione_sociale, codice_articolo, ds_articolo, tessuto, descrizione, "
    "codice_stagione, stato, codice_ciclo_gestionale, note, versione, "
    "created_by_username, created_at, updated_by_username, updated_at"
)


class ApiError(Exception):
    def __init__(self, status, message, extra=None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.extra = extra or {}


def _json_default(value):
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    raise TypeError(f"Not serializable: {type(value)}")


def _to_json(value):
    return json.loads(json.dumps(value, default=_json_default))


def _current_user():
    return request.environ["intex.user"]


def _clean(value, max_len=None):
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    return text[:max_len] if max_len else text


def _parse_scheda_payload(data, partial):
    out = {}
    for field in EDITABLE_FIELDS:
        if partial and field not in data:
            continue
        out[field] = _clean(data.get(field), None if field in ("descrizione", "note") else 255)

    if "data_scheda" in out:
        raw = out["data_scheda"]
        if raw is None:
            out["data_scheda"] = date.today()
        else:
            try:
                out["data_scheda"] = datetime.strptime(raw[:10], "%Y-%m-%d").date()
            except ValueError:
                raise ApiError(400, "Data scheda non valida (atteso YYYY-MM-DD)")

    if "stato" in out:
        out["stato"] = out["stato"] or "ricetta"
        if out["stato"] not in STATI:
            raise ApiError(400, f"Stato non valido: {out['stato']}")

    if not partial and not out.get("codice_cliente"):
        raise ApiError(400, "Il cliente è obbligatorio")
    if partial and "codice_cliente" in out and not out["codice_cliente"]:
        raise ApiError(400, "Il cliente è obbligatorio")

    if "fasi" in data or not partial:
        fasi = []
        for item in data.get("fasi") or []:
            ds_fase = _clean(item.get("ds_fase"), 255)
            if not ds_fase:
                continue
            fasi.append(
                {
                    "codice_fase": _clean(item.get("codice_fase"), 50),
                    "ds_fase": ds_fase,
                    "note": _clean(item.get("note")),
                }
            )
        out["fasi"] = fasi
    return out


# ---------------------------------------------------------------------------
# Codice ciclo interno: {codice_cliente}_{progressivo:04d}_{revisione:02d}
# ---------------------------------------------------------------------------

def format_codice_ciclo(codice_cliente, progressivo, revisione):
    return f"{codice_cliente}_{progressivo:04d}_{revisione:02d}"


def format_archiviazione(progressivo):
    return f"LAV.{progressivo:04d}"


def _next_progressivo(cur, codice_cliente, lock):
    if lock:
        cur.execute(
            "SELECT pg_advisory_xact_lock(hashtext(%s))",
            (f"schede_prototipo:{codice_cliente}",),
        )
    cur.execute(
        """
        SELECT GREATEST(
          (SELECT max(split_part(codice_ciclo, '_', 2)::int)
             FROM cicli_testate
            WHERE codice_ciclo ~ %(pattern)s),
          (SELECT max(progressivo) FROM schede_prototipo WHERE codice_cliente = %(cliente)s),
          0
        ) + 1
        """,
        {"pattern": f"^{re.escape(codice_cliente)}_[0-9]{{4}}_[0-9]{{2}}$", "cliente": codice_cliente},
    )
    return cur.fetchone()[0]


# ---------------------------------------------------------------------------
# Lettura / snapshot
# ---------------------------------------------------------------------------

def _load_fasi(cur, scheda_id):
    cur.execute(
        """
        SELECT sequenza, codice_fase, ds_fase, note
        FROM schede_prototipo_fasi WHERE scheda_id = %s ORDER BY sequenza
        """,
        (scheda_id,),
    )
    return fetch_dicts(cur)


def _load_foto(cur, scheda_id):
    cur.execute(
        """
        SELECT id, tipo, didascalia, width, height, size_bytes, uploaded_by_username, created_at
        FROM schede_prototipo_foto
        WHERE scheda_id = %s AND deleted_at IS NULL
        ORDER BY created_at, id
        """,
        (scheda_id,),
    )
    return fetch_dicts(cur)


def _load_scheda(cur, scheda_id, for_update=False):
    cur.execute(
        f"""
        SELECT {SCHEDA_COLUMNS} FROM schede_prototipo
        WHERE id = %s AND deleted_at IS NULL
        {"FOR UPDATE" if for_update else ""}
        """,
        (scheda_id,),
    )
    rows = fetch_dicts(cur)
    if not rows:
        raise ApiError(404, "Scheda non trovata")
    scheda = rows[0]
    scheda["fasi"] = _load_fasi(cur, scheda_id)
    scheda["foto"] = _load_foto(cur, scheda_id)
    return scheda


def _snapshot(scheda):
    data = {k: scheda.get(k) for k in ("codice_ciclo_interno", "progressivo", "revisione", *EDITABLE_FIELDS)}
    data["fasi"] = [
        {k: f.get(k) for k in ("codice_fase", "ds_fase", "note")} for f in scheda.get("fasi", [])
    ]
    data["foto"] = [
        {k: f.get(k) for k in ("id", "tipo", "didascalia")} for f in scheda.get("foto", [])
    ]
    return _to_json(data)


def _diff_fields(old, new):
    changed = []
    for key in ("codice_ciclo_interno", *EDITABLE_FIELDS, "fasi", "foto"):
        if old.get(key) != new.get(key):
            changed.append(key)
    return changed


def _record_version(cur, scheda_id, versione, azione, campi, snapshot, user):
    cur.execute(
        """
        INSERT INTO schede_prototipo_versioni
          (scheda_id, versione, azione, campi_modificati, snapshot, changed_by, changed_by_username)
        VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s)
        """,
        (scheda_id, versione, azione, campi, json.dumps(snapshot), user["id"], user["username"]),
    )


def _bump_version(cur, scheda_id, azione, user, old_snapshot=None):
    """Incrementa versione, salva snapshot e campi modificati. Ritorna la scheda aggiornata."""
    cur.execute(
        """
        UPDATE schede_prototipo
        SET versione = versione + 1, updated_at = now(), updated_by = %s, updated_by_username = %s
        WHERE id = %s
        """,
        (user["id"], user["username"], scheda_id),
    )
    scheda = _load_scheda(cur, scheda_id)
    snapshot = _snapshot(scheda)
    campi = _diff_fields(old_snapshot, snapshot) if old_snapshot else []
    _record_version(cur, scheda_id, scheda["versione"], azione, campi, snapshot, user)
    return scheda


def _write_fasi(cur, scheda_id, fasi):
    cur.execute("DELETE FROM schede_prototipo_fasi WHERE scheda_id = %s", (scheda_id,))
    for idx, fase in enumerate(fasi, start=1):
        cur.execute(
            """
            INSERT INTO schede_prototipo_fasi (scheda_id, sequenza, codice_fase, ds_fase, note)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (scheda_id, idx, fase["codice_fase"], fase["ds_fase"], fase["note"]),
        )


def _insert_scheda(cur, fields, progressivo, revisione, user):
    codice = format_codice_ciclo(fields["codice_cliente"], progressivo, revisione)
    values = {
        **{k: fields.get(k) for k in EDITABLE_FIELDS},
        "codice_ciclo_interno": codice,
        "progressivo": progressivo,
        "revisione": revisione,
        "user_id": user["id"],
        "username": user["username"],
    }
    values["data_scheda"] = values["data_scheda"] or date.today()
    values["stato"] = values["stato"] or "ricetta"
    values["codice_archiviazione"] = values["codice_archiviazione"] or format_archiviazione(progressivo)
    cur.execute(
        """
        INSERT INTO schede_prototipo (
          codice_ciclo_interno, progressivo, revisione, codice_archiviazione, data_scheda,
          codice_cliente, ragione_sociale, codice_articolo, ds_articolo, tessuto, descrizione,
          codice_stagione, stato, codice_ciclo_gestionale, note,
          created_by, created_by_username, updated_by, updated_by_username
        ) VALUES (
          %(codice_ciclo_interno)s, %(progressivo)s, %(revisione)s, %(codice_archiviazione)s, %(data_scheda)s,
          %(codice_cliente)s, %(ragione_sociale)s, %(codice_articolo)s, %(ds_articolo)s, %(tessuto)s, %(descrizione)s,
          %(codice_stagione)s, %(stato)s, %(codice_ciclo_gestionale)s, %(note)s,
          %(user_id)s, %(username)s, %(user_id)s, %(username)s
        ) RETURNING id
        """,
        values,
    )
    return cur.fetchone()[0]


# ---------------------------------------------------------------------------
# Foto
# ---------------------------------------------------------------------------

def _save_image(upload, scheda_id):
    try:
        image = Image.open(upload.file)
        image = ImageOps.exif_transpose(image)
    except Exception:
        raise ApiError(400, f"File non riconosciuto come immagine: {upload.raw_filename}")
    if image.mode not in ("RGB", "L"):
        image = image.convert("RGB")

    folder = FOTO_DIR / str(scheda_id)
    folder.mkdir(parents=True, exist_ok=True)
    stem = uuid.uuid4().hex

    full = image.copy()
    full.thumbnail((FOTO_MAX_SIDE, FOTO_MAX_SIDE))
    full_name = f"{stem}.jpg"
    full.save(folder / full_name, "JPEG", quality=85, optimize=True)

    thumb = image.copy()
    thumb.thumbnail((THUMB_MAX_SIDE, THUMB_MAX_SIDE))
    thumb_name = f"{stem}_thumb.jpg"
    thumb.save(folder / thumb_name, "JPEG", quality=78, optimize=True)

    return {
        "filename": f"{scheda_id}/{full_name}",
        "thumb_filename": f"{scheda_id}/{thumb_name}",
        "width": full.width,
        "height": full.height,
        "size_bytes": (folder / full_name).stat().st_size,
    }


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

def _handle(fn):
    def wrapper(*args, **kwargs):
        try:
            return _to_json(fn(*args, **kwargs))
        except ApiError as exc:
            response.status = exc.status
            return {"error": exc.message, **_to_json(exc.extra)}

    wrapper.__name__ = fn.__name__
    return wrapper


def _int_query(name, default, minimum=1, maximum=None):
    try:
        value = int(request.query.get(name, default))
    except (TypeError, ValueError):
        value = default
    value = max(value, minimum)
    return min(value, maximum) if maximum else value


def register_schede_routes(app, db_pool):
    @app.route("/api/schede", method="GET")
    @_handle
    def list_schede():
        page = _int_query("page", 1)
        limit = _int_query("limit", 30, maximum=100)
        q = normalize_text(request.query.get("q", ""))
        where = ["s.deleted_at IS NULL"]
        params = {"limit": limit, "offset": (page - 1) * limit}

        for field in ("stato", "codice_stagione", "codice_cliente"):
            value = (request.query.get(field) or "").strip()
            if value:
                where.append(f"s.{field} = %({field})s")
                params[field] = value

        if q:
            searchable = (
                "regexp_replace(unaccent(upper(concat_ws(' ', s.codice_ciclo_interno, s.codice_archiviazione, "
                "s.codice_cliente, s.ragione_sociale, s.codice_articolo, s.ds_articolo, s.tessuto, "
                "s.descrizione, s.codice_stagione, s.codice_ciclo_gestionale, s.note, "
                "(SELECT string_agg(f.ds_fase, ' ') FROM schede_prototipo_fasi f WHERE f.scheda_id = s.id)))), "
                "'[^[:alnum:][:space:]_]', ' ', 'g')"
            )
            token_clauses = []
            for idx, token in enumerate(q.split()[:8]):
                params[f"tok{idx}"] = f"%{token}%"
                token_clauses.append(f"{searchable} LIKE %(tok{idx})s")
            params["q"] = q
            where.append(
                f"(({' AND '.join(token_clauses)}) "
                "OR word_similarity(%(q)s, unaccent(upper(coalesce(s.ragione_sociale, '')))) > 0.5)"
            )

        where_sql = " AND ".join(where)
        with db_cursor(db_pool) as cur:
            cur.execute(f"SELECT count(*) FROM schede_prototipo s WHERE {where_sql}", params)
            total = cur.fetchone()[0]
            cur.execute(
                f"""
                SELECT s.id, s.codice_ciclo_interno, s.codice_archiviazione, s.data_scheda,
                       s.codice_cliente, s.ragione_sociale, s.codice_articolo, s.ds_articolo,
                       s.tessuto, s.codice_stagione, s.stato, s.versione, s.updated_at,
                       s.updated_by_username,
                       (SELECT count(*) FROM schede_prototipo_fasi f WHERE f.scheda_id = s.id) AS n_fasi,
                       (SELECT count(*) FROM schede_prototipo_foto p
                         WHERE p.scheda_id = s.id AND p.deleted_at IS NULL) AS n_foto,
                       (SELECT p.id FROM schede_prototipo_foto p
                         WHERE p.scheda_id = s.id AND p.deleted_at IS NULL
                         ORDER BY (p.tipo = 'prototipo') DESC, p.created_at DESC LIMIT 1) AS cover_foto_id
                FROM schede_prototipo s
                WHERE {where_sql}
                ORDER BY s.updated_at DESC
                LIMIT %(limit)s OFFSET %(offset)s
                """,
                params,
            )
            items = fetch_dicts(cur)
        return {
            "data": items,
            "total": total,
            "page": page,
            "pages": max((total + limit - 1) // limit, 1),
        }

    @app.route("/api/schede/prossimo-codice", method="GET")
    @_handle
    def prossimo_codice():
        codice_cliente = (request.query.get("codice_cliente") or "").strip()
        if not codice_cliente:
            raise ApiError(400, "codice_cliente obbligatorio")
        with db_cursor(db_pool) as cur:
            progressivo = _next_progressivo(cur, codice_cliente, lock=False)
        return {
            "codice_ciclo_interno": format_codice_ciclo(codice_cliente, progressivo, 1),
            "progressivo": progressivo,
            "codice_archiviazione": format_archiviazione(progressivo),
        }

    @app.route("/api/schede", method="POST")
    @_handle
    def create_scheda():
        user = _current_user()
        fields = _parse_scheda_payload(request.json or {}, partial=False)
        with db_cursor(db_pool, commit=True) as cur:
            progressivo = _next_progressivo(cur, fields["codice_cliente"], lock=True)
            scheda_id = _insert_scheda(cur, fields, progressivo, 1, user)
            _write_fasi(cur, scheda_id, fields["fasi"])
            scheda = _load_scheda(cur, scheda_id)
            _record_version(cur, scheda_id, 1, "creazione", [], _snapshot(scheda), user)
        response.status = 201
        return scheda

    @app.route("/api/schede/<scheda_id:int>", method="GET")
    @_handle
    def get_scheda(scheda_id):
        with db_cursor(db_pool) as cur:
            return _load_scheda(cur, scheda_id)

    @app.route("/api/schede/<scheda_id:int>", method="PATCH")
    @_handle
    def update_scheda(scheda_id):
        user = _current_user()
        data = request.json or {}
        fields = _parse_scheda_payload(data, partial=True)
        with db_cursor(db_pool, commit=True) as cur:
            current = _load_scheda(cur, scheda_id, for_update=True)
            expected = data.get("versione")
            if expected is not None and int(expected) != current["versione"]:
                raise ApiError(
                    409,
                    "La scheda è stata modificata da un altro utente. Ricarica per vedere l'ultima versione.",
                    {"versione_corrente": current["versione"]},
                )
            old_snapshot = _snapshot(current)
            fasi = fields.pop("fasi", None)

            if fields.get("codice_cliente") and fields["codice_cliente"] != current["codice_cliente"]:
                progressivo = _next_progressivo(cur, fields["codice_cliente"], lock=True)
                fields["progressivo"] = progressivo
                fields["revisione"] = 1
                fields["codice_ciclo_interno"] = format_codice_ciclo(fields["codice_cliente"], progressivo, 1)
                if current["codice_archiviazione"] == format_archiviazione(current["progressivo"]):
                    fields["codice_archiviazione"] = format_archiviazione(progressivo)

            if fields:
                sets = ", ".join(f"{k} = %({k})s" for k in fields)
                cur.execute(
                    f"UPDATE schede_prototipo SET {sets} WHERE id = %(id)s",
                    {**fields, "id": scheda_id},
                )
            if fasi is not None:
                _write_fasi(cur, scheda_id, fasi)

            new_snapshot = _snapshot(_load_scheda(cur, scheda_id))
            if not _diff_fields(old_snapshot, new_snapshot):
                return _load_scheda(cur, scheda_id)
            return _bump_version(cur, scheda_id, "modifica", user, old_snapshot)

    @app.route("/api/schede/<scheda_id:int>", method="DELETE")
    @_handle
    def delete_scheda(scheda_id):
        user = _current_user()
        with db_cursor(db_pool, commit=True) as cur:
            current = _load_scheda(cur, scheda_id, for_update=True)
            _bump_version(cur, scheda_id, "eliminazione", user, _snapshot(current))
            cur.execute("UPDATE schede_prototipo SET deleted_at = now() WHERE id = %s", (scheda_id,))
        return {"status": "ok"}

    @app.route("/api/schede/<scheda_id:int>/revisione", method="POST")
    @_handle
    def create_revisione(scheda_id):
        """Nuova scheda con stesso progressivo e revisione successiva (es. _0024_01 -> _0024_02)."""
        user = _current_user()
        with db_cursor(db_pool, commit=True) as cur:
            source = _load_scheda(cur, scheda_id)
            cur.execute(
                "SELECT pg_advisory_xact_lock(hashtext(%s))",
                (f"schede_prototipo:{source['codice_cliente']}",),
            )
            cur.execute(
                "SELECT max(revisione) FROM schede_prototipo WHERE codice_cliente = %s AND progressivo = %s",
                (source["codice_cliente"], source["progressivo"]),
            )
            revisione = (cur.fetchone()[0] or 0) + 1
            fields = {k: source.get(k) for k in EDITABLE_FIELDS}
            fields["stato"] = "ricetta"
            fields["data_scheda"] = date.today()
            new_id = _insert_scheda(cur, fields, source["progressivo"], revisione, user)
            _write_fasi(cur, new_id, source["fasi"])
            cur.execute(
                """
                INSERT INTO schede_prototipo_foto
                  (scheda_id, tipo, filename, thumb_filename, mime_type, size_bytes, width, height,
                   didascalia, uploaded_by, uploaded_by_username, created_at)
                SELECT %s, tipo, filename, thumb_filename, mime_type, size_bytes, width, height,
                       didascalia, uploaded_by, uploaded_by_username, created_at
                FROM schede_prototipo_foto WHERE scheda_id = %s AND deleted_at IS NULL
                """,
                (new_id, scheda_id),
            )
            scheda = _load_scheda(cur, new_id)
            _record_version(cur, new_id, 1, f"revisione da {source['codice_ciclo_interno']}", [], _snapshot(scheda), user)
        response.status = 201
        return scheda

    # --- Versioni --------------------------------------------------------

    @app.route("/api/schede/<scheda_id:int>/versioni", method="GET")
    @_handle
    def list_versioni(scheda_id):
        with db_cursor(db_pool) as cur:
            cur.execute(
                """
                SELECT versione, azione, campi_modificati, changed_by_username, changed_at
                FROM schede_prototipo_versioni WHERE scheda_id = %s ORDER BY versione DESC
                """,
                (scheda_id,),
            )
            return {"data": fetch_dicts(cur)}

    @app.route("/api/schede/<scheda_id:int>/versioni/<versione:int>", method="GET")
    @_handle
    def get_versione(scheda_id, versione):
        with db_cursor(db_pool) as cur:
            cur.execute(
                """
                SELECT versione, azione, campi_modificati, snapshot, changed_by_username, changed_at
                FROM schede_prototipo_versioni WHERE scheda_id = %s AND versione = %s
                """,
                (scheda_id, versione),
            )
            rows = fetch_dicts(cur)
        if not rows:
            raise ApiError(404, "Versione non trovata")
        return rows[0]

    @app.route("/api/schede/<scheda_id:int>/versioni/<versione:int>/ripristina", method="POST")
    @_handle
    def restore_versione(scheda_id, versione):
        """Riporta campi e fasi allo snapshot indicato creando una nuova versione (le foto restano)."""
        user = _current_user()
        with db_cursor(db_pool, commit=True) as cur:
            current = _load_scheda(cur, scheda_id, for_update=True)
            cur.execute(
                "SELECT snapshot FROM schede_prototipo_versioni WHERE scheda_id = %s AND versione = %s",
                (scheda_id, versione),
            )
            row = cur.fetchone()
            if not row:
                raise ApiError(404, "Versione non trovata")
            snapshot = row[0]
            old_snapshot = _snapshot(current)
            fields = {k: snapshot.get(k) for k in EDITABLE_FIELDS if k != "codice_cliente"}
            fields["data_scheda"] = fields.get("data_scheda") or current["data_scheda"]
            fields["stato"] = fields.get("stato") or current["stato"]
            sets = ", ".join(f"{k} = %({k})s" for k in fields)
            cur.execute(f"UPDATE schede_prototipo SET {sets} WHERE id = %(id)s", {**fields, "id": scheda_id})
            _write_fasi(
                cur,
                scheda_id,
                [
                    {"codice_fase": f.get("codice_fase"), "ds_fase": f.get("ds_fase"), "note": f.get("note")}
                    for f in snapshot.get("fasi", [])
                    if f.get("ds_fase")
                ],
            )
            return _bump_version(cur, scheda_id, f"ripristino v{versione}", user, old_snapshot)

    # --- Foto ------------------------------------------------------------

    @app.route("/api/schede/<scheda_id:int>/foto", method="POST")
    @_handle
    def upload_foto(scheda_id):
        user = _current_user()
        uploads = request.files.getall("foto")
        if not uploads:
            raise ApiError(400, "Nessuna foto ricevuta (campo 'foto')")
        tipo = (request.forms.get("tipo") or "prototipo").strip()
        if tipo not in TIPI_FOTO:
            raise ApiError(400, f"Tipo foto non valido: {tipo}")
        didascalia = _clean(request.forms.getunicode("didascalia"))

        with db_cursor(db_pool, commit=True) as cur:
            current = _load_scheda(cur, scheda_id, for_update=True)
            old_snapshot = _snapshot(current)
            for upload in uploads:
                saved = _save_image(upload, scheda_id)
                cur.execute(
                    """
                    INSERT INTO schede_prototipo_foto
                      (scheda_id, tipo, filename, thumb_filename, mime_type, size_bytes, width, height,
                       didascalia, uploaded_by, uploaded_by_username)
                    VALUES (%s, %s, %s, %s, 'image/jpeg', %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        scheda_id, tipo, saved["filename"], saved["thumb_filename"], saved["size_bytes"],
                        saved["width"], saved["height"], didascalia, user["id"], user["username"],
                    ),
                )
            return _bump_version(cur, scheda_id, "foto aggiunte", user, old_snapshot)

    @app.route("/api/schede/<scheda_id:int>/foto/<foto_id:int>", method="PATCH")
    @_handle
    def update_foto(scheda_id, foto_id):
        user = _current_user()
        data = request.json or {}
        updates = {}
        if "tipo" in data:
            if data["tipo"] not in TIPI_FOTO:
                raise ApiError(400, f"Tipo foto non valido: {data['tipo']}")
            updates["tipo"] = data["tipo"]
        if "didascalia" in data:
            updates["didascalia"] = _clean(data["didascalia"])
        if not updates:
            raise ApiError(400, "Nessun campo da aggiornare")
        with db_cursor(db_pool, commit=True) as cur:
            current = _load_scheda(cur, scheda_id, for_update=True)
            old_snapshot = _snapshot(current)
            sets = ", ".join(f"{k} = %({k})s" for k in updates)
            cur.execute(
                f"""
                UPDATE schede_prototipo_foto SET {sets}
                WHERE id = %(foto_id)s AND scheda_id = %(scheda_id)s AND deleted_at IS NULL
                """,
                {**updates, "foto_id": foto_id, "scheda_id": scheda_id},
            )
            if cur.rowcount == 0:
                raise ApiError(404, "Foto non trovata")
            return _bump_version(cur, scheda_id, "foto modificata", user, old_snapshot)

    @app.route("/api/schede/<scheda_id:int>/foto/<foto_id:int>", method="DELETE")
    @_handle
    def delete_foto(scheda_id, foto_id):
        user = _current_user()
        with db_cursor(db_pool, commit=True) as cur:
            current = _load_scheda(cur, scheda_id, for_update=True)
            old_snapshot = _snapshot(current)
            cur.execute(
                """
                UPDATE schede_prototipo_foto SET deleted_at = now()
                WHERE id = %s AND scheda_id = %s AND deleted_at IS NULL
                """,
                (foto_id, scheda_id),
            )
            if cur.rowcount == 0:
                raise ApiError(404, "Foto non trovata")
            return _bump_version(cur, scheda_id, "foto eliminata", user, old_snapshot)

    @app.route("/api/schede/<scheda_id:int>/foto/<foto_id:int>/file", method="GET")
    def get_foto_file(scheda_id, foto_id):
        thumb = request.query.get("size") == "thumb"
        with db_cursor(db_pool) as cur:
            cur.execute(
                """
                SELECT filename, thumb_filename FROM schede_prototipo_foto
                WHERE id = %s AND scheda_id = %s
                """,
                (foto_id, scheda_id),
            )
            row = cur.fetchone()
        # HTTPResponse sostituisce gli header globali: CORS va impostato qui.
        if not row:
            return HTTPResponse(status=404, body="Foto non trovata", headers={"Access-Control-Allow-Origin": "*"})
        name = row[1] if thumb and row[1] else row[0]
        resp = static_file(name, root=str(FOTO_DIR), mimetype="image/jpeg")
        resp.set_header("Access-Control-Allow-Origin", "*")
        resp.set_header("Cache-Control", "private, max-age=31536000, immutable")
        return resp
