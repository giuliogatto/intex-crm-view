"""Ricerca fuzzy su anagrafiche gestionale (clienti, articoli, fasi, stagioni).

Pensata per testo da speech-to-text: tollera errori di trascrizione (pg_trgm)
e privilegia le voci più usate nei cicli esistenti.
"""

import math
import re
import threading
import time

from bottle import request

from db_utils import db_cursor, fetch_dicts, normalize_text

USAGE_TTL_SECONDS = 60 * 60
MIN_SIMILARITY = 0.2

# Parole che il parlato aggiunge ma che non compaiono nelle descrizioni anagrafiche.
_STOPWORDS = {
    "IL", "LO", "LA", "I", "GLI", "LE", "UN", "UNA", "UNO", "DI", "DEL", "DELLA", "DEI",
    "A", "AL", "ALLA", "DA", "IN", "CON", "SU", "PER", "E", "ED", "POI", "QUINDI", "PRIMA", "DOPO", "INFINE",
    "MINUTI", "MINUTO", "MIN", "GRADI", "ORE", "ORA", "CIRCA", "FASE", "CLIENTE", "ARTICOLO",
}

_SQL_NORMALIZE = "regexp_replace(unaccent(upper({col})), '[^[:alnum:][:space:]_]', ' ', 'g')"

_usage_cache = {}
_usage_lock = threading.Lock()


def _cached(key, loader):
    now = time.time()
    with _usage_lock:
        entry = _usage_cache.get(key)
        if entry and now - entry[0] < USAGE_TTL_SECONDS:
            return entry[1]
    value = loader()
    with _usage_lock:
        _usage_cache[key] = (now, value)
    return value


def _usage_map(db_pool, key, sql):
    def load():
        with db_cursor(db_pool) as cur:
            cur.execute(sql)
            rows = cur.fetchall()
        counts = {tuple(r[:-1]) if len(r) > 2 else r[0]: r[-1] for r in rows}
        top = max(counts.values(), default=1)
        return counts, top

    return _cached(key, load)


def _usage_boost(count, top):
    if not count:
        return 0.0
    return 0.15 * math.log1p(count) / math.log1p(max(top, 1))


def _matching_query(raw):
    """Rimuove numeri e parole di contorno: 'stone wash 40 minuti pomice' -> 'STONE WASH POMICE'."""
    tokens = [t for t in normalize_text(raw).split() if t not in _STOPWORDS and not t.isdigit()]
    return " ".join(tokens) or normalize_text(raw)


def _limit(default=8, maximum=30):
    try:
        return max(1, min(int(request.query.get("limit", default)), maximum))
    except (TypeError, ValueError):
        return default


def _synonym_variants(db_pool, q_norm, max_variants=8):
    """'STONE WASH POMICE' -> ['STONE WASH POMICE', 'STW POMICE', ...] usando ricerca_sinonimi.

    Ritorna (varianti, coppie (termine_trovato, sinonimo)) per poter capire quali parole
    dettate sono state "consumate" da un'abbreviazione.
    """

    def load():
        groups = {}
        try:
            with db_cursor(db_pool) as cur:
                cur.execute("SELECT gruppo, termine FROM ricerca_sinonimi")
                for gruppo, termine in cur.fetchall():
                    groups.setdefault(gruppo, set()).add(normalize_text(termine))
        except Exception:
            return []
        return [sorted(terms, key=len, reverse=True) for terms in groups.values()]

    variants = [q_norm]
    pairs = []
    if not q_norm:
        return variants, pairs
    padded = f" {q_norm} "
    for terms in _cached("sinonimi", load):
        # Termini cortissimi (T, TI) come chiave generano troppi falsi positivi.
        found = next((t for t in terms if len(t) >= 3 and f" {t} " in padded), None)
        if not found:
            continue
        for alt in terms:
            if alt != found and len(alt) >= 2:
                variants.append(padded.replace(f" {found} ", f" {alt} ").strip())
                pairs.append((found, alt))
        if len(variants) >= max_variants:
            break
    return variants[:max_variants], pairs


_NOTE_FILLER = {"POI", "E", "ED", "PRIMA", "DOPO", "INFINE", "QUINDI", "FASE", "CON", "DI", "IL", "LA", "LO"}


def _coverage(ds_norm, query_tokens):
    """Quota di parole della fase presenti nel dettato: premia 'TINTO' per 'tinto marrone'."""
    ds_tokens = [t for t in ds_norm.split() if len(t) >= 2 and not t.isdigit()]
    if not ds_tokens or not query_tokens:
        return 0.0

    def matches(token):
        if token in query_tokens:
            return True
        return len(token) >= 4 and any(len(q) >= 4 and (q.startswith(token) or token.startswith(q)) for q in query_tokens)

    return sum(1 for t in ds_tokens if matches(t)) / len(ds_tokens)


def _nota_suggerita(raw_q, ds_norm, pairs):
    """Parole dettate non coperte dalla fase scelta: 'stone wash 40 minuti pomice' + STW POMICE -> '40 minuti'."""
    ds_tokens = set(ds_norm.split())
    consumed = set()
    for found, alt in pairs:
        if f" {alt} " in f" {ds_norm} ":
            consumed.update(found.split())
    words = []
    for word in (raw_q or "").split():
        token = normalize_text(word)
        if token and token not in ds_tokens and token not in consumed and token not in _NOTE_FILLER:
            words.append(word)
    return " ".join(words)


def _rank(rows, q_norm, usage_key, usage, variants=None):
    counts, top = usage
    synonyms = [v for v in (variants or []) if v and v != q_norm]
    ranked = []
    for row in rows:
        score = float(row.pop("sim") or 0)
        norm = (row.pop("norm") or "").strip()
        if q_norm and norm == q_norm:
            score += 0.5
        elif q_norm and norm.startswith(q_norm):
            score += 0.3
        elif q_norm and q_norm in norm:
            score += 0.2
        elif any(norm.startswith(v) for v in synonyms):
            score += 0.25
        elif any(v in norm for v in synonyms):
            score += 0.15
        if row.pop("is_code", False):
            score += 2
        score += _usage_boost(counts.get(usage_key(row)), top)
        row["score"] = round(score, 3)
        ranked.append(row)
    ranked.sort(key=lambda r: r["score"], reverse=True)
    return ranked


def search_clienti(db_pool, raw_q, limit):
    q_norm = _matching_query(raw_q)
    raw_code = (raw_q or "").strip()
    usage = _usage_map(
        db_pool,
        "clienti",
        "SELECT codice_cliente, count(*) FROM cicli_testate GROUP BY codice_cliente",
    )
    norm = _SQL_NORMALIZE.format(col="ragione_sociale")
    with db_cursor(db_pool) as cur:
        cur.execute(
            f"""
            SELECT codice_cliente AS codice, ragione_sociale, norm,
                   GREATEST(word_similarity(%(q)s, norm), similarity(%(q)s, norm)) AS sim,
                   codice_cliente = %(code)s AS is_code
            FROM (SELECT codice_cliente, ragione_sociale, {norm} AS norm FROM cicli_clienti) c
            WHERE %(q)s = ''
               OR codice_cliente = %(code)s
               OR norm LIKE '%%' || %(q)s || '%%'
               OR word_similarity(%(q)s, norm) > %(min_sim)s
            ORDER BY sim DESC
            LIMIT 60
            """,
            {"q": q_norm, "code": raw_code, "min_sim": MIN_SIMILARITY},
        )
        rows = fetch_dicts(cur)
    return _rank(rows, q_norm, lambda r: r["codice"], usage)[:limit]


def search_articoli(db_pool, raw_q, codice_cliente, limit):
    q_norm = _matching_query(raw_q)
    raw_code = (raw_q or "").strip().upper()
    usage = _usage_map(
        db_pool,
        "articoli",
        "SELECT codice_cliente, codice_articolo, count(*) FROM cicli_testate GROUP BY 1, 2",
    )
    norm = _SQL_NORMALIZE.format(col="coalesce(ds_articolo, '')")
    params = {"q": q_norm, "code": raw_code, "min_sim": MIN_SIMILARITY, "cliente": codice_cliente}
    if codice_cliente:
        source = f"""
            SELECT codice_cliente, codice_articolo, ds_articolo, {norm} AS norm
            FROM articoli_cliente WHERE codice_cliente = %(cliente)s
        """
    else:
        source = f"""
            SELECT DISTINCT ON (codice_articolo) NULL::varchar AS codice_cliente,
                   codice_articolo, ds_articolo, {norm} AS norm
            FROM articoli_cliente
            ORDER BY codice_articolo
        """
    with db_cursor(db_pool) as cur:
        cur.execute(
            f"""
            SELECT codice_cliente, codice_articolo AS codice, ds_articolo AS descrizione, norm,
                   GREATEST(word_similarity(%(q)s, norm), similarity(%(q)s, norm)) AS sim,
                   upper(codice_articolo) = %(code)s AS is_code
            FROM ({source}) a
            WHERE codice_articolo ~ '[[:alnum:]]'
              AND (%(q)s = ''
               OR upper(codice_articolo) = %(code)s
               OR norm LIKE '%%' || %(q)s || '%%'
               OR word_similarity(%(q)s, norm) > %(min_sim)s)
            ORDER BY sim DESC
            LIMIT 200
            """,
            params,
        )
        rows = fetch_dicts(cur)
    ranked = _rank(rows, q_norm, lambda r: (r["codice_cliente"], r["codice"]), usage)
    for row in ranked:
        row.pop("codice_cliente", None)
    return ranked[:limit]


def search_fasi(db_pool, raw_q, limit):
    q_norm = _matching_query(raw_q)
    raw_code = (raw_q or "").strip()
    usage = _usage_map(
        db_pool,
        "fasi",
        "SELECT codice_fase, count(*) FROM cicli_fasi WHERE codice_fase IS NOT NULL GROUP BY 1",
    )
    variants, pairs = _synonym_variants(db_pool, q_norm)
    norm = _SQL_NORMALIZE.format(col="coalesce(ds_fase, '')")
    with db_cursor(db_pool) as cur:
        cur.execute(
            f"""
            SELECT * FROM (
              SELECT codice_fase AS codice, ds_fase AS descrizione, norm,
                     (SELECT max(GREATEST(word_similarity(v, norm), similarity(v, norm)))
                        FROM unnest(%(variants)s::text[]) v) AS sim,
                     (SELECT bool_or(norm LIKE '%%' || v || '%%')
                        FROM unnest(%(variants)s::text[]) v) AS is_contained,
                     ltrim(codice_fase, '0') = ltrim(%(code)s, '0') AS is_code
              FROM (SELECT codice_fase, ds_fase, {norm} AS norm FROM fasi_lavoro) f
            ) x
            WHERE %(q)s = '' OR is_code OR is_contained OR sim > %(min_sim)s
            ORDER BY sim DESC
            LIMIT 60
            """,
            {"q": q_norm, "variants": variants, "code": raw_code, "min_sim": MIN_SIMILARITY},
        )
        rows = fetch_dicts(cur)
    query_tokens = {t for v in variants for t in v.split()}
    for row in rows:
        row.pop("is_contained")
        ds_norm = (row["norm"] or "").strip()
        row["nota_suggerita"] = _nota_suggerita(raw_q, ds_norm, pairs)
        row["sim"] = float(row["sim"] or 0) + 0.4 * _coverage(ds_norm, query_tokens)
    ranked = _rank(rows, q_norm, lambda r: r["codice"], usage, variants)
    counts, _ = usage
    for row in ranked:
        row["utilizzi"] = counts.get(row["codice"], 0)
    return ranked[:limit]


_SEASON_SPEECH = [
    (r"\bPRIMAVERA\s*E?\s*ESTATE\b", "PE"),
    (r"\bAUTUNNO\s*E?\s*INVERNO\b", "AI"),
    (r"\bPRIMAVERA\b", "PE"),
    (r"\bAUTUNNO\b|\bINVERNO\b", "AI"),
    (r"\b(?:19|20)(\d{2})\b", r"\1"),
]
_SEASON_RE = re.compile(r"^(PE|AI)\s*(\d{2})$")


def _season_sort_key(code):
    match = _SEASON_RE.match(code.upper())
    if match:
        return (0, -int(match.group(2)), match.group(1))
    return (1, 0, code)


def search_stagioni(db_pool, raw_q, limit):
    q_norm = normalize_text(raw_q)
    for pattern, repl in _SEASON_SPEECH:
        q_norm = re.sub(pattern, repl, q_norm)
    q_compact = q_norm.replace(" ", "")
    with db_cursor(db_pool) as cur:
        cur.execute("SELECT codice_stagione AS codice, ds_stagione AS descrizione FROM cicli_stagioni")
        rows = fetch_dicts(cur)
    out = []
    for row in rows:
        code_compact = normalize_text(row["codice"]).replace(" ", "")
        desc_compact = normalize_text(row["descrizione"]).replace(" ", "")
        if not code_compact:
            continue
        if q_compact and q_compact not in code_compact and q_compact not in desc_compact:
            continue
        row["descrizione"] = row["descrizione"] or row["codice"]
        row["exact"] = bool(q_compact) and code_compact == q_compact
        out.append(row)
    out.sort(key=lambda r: (not r["exact"], _season_sort_key(r["codice"])))
    for row in out:
        row.pop("exact")
    return out[:limit]


def register_lookup_routes(app, db_pool):
    @app.route("/api/lookup/clienti", method="GET")
    def lookup_clienti():
        return {"data": search_clienti(db_pool, request.query.get("q", ""), _limit())}

    @app.route("/api/lookup/articoli", method="GET")
    def lookup_articoli():
        codice_cliente = (request.query.get("codice_cliente") or "").strip() or None
        return {"data": search_articoli(db_pool, request.query.get("q", ""), codice_cliente, _limit())}

    @app.route("/api/lookup/fasi", method="GET")
    def lookup_fasi():
        return {"data": search_fasi(db_pool, request.query.get("q", ""), _limit())}

    @app.route("/api/lookup/stagioni", method="GET")
    def lookup_stagioni():
        return {"data": search_stagioni(db_pool, request.query.get("q", ""), _limit(12, 50))}
