import re
import unicodedata
from contextlib import contextmanager


@contextmanager
def db_cursor(db_pool, commit=False):
    conn = db_pool.get_conn()
    cursor = conn.cursor()
    try:
        yield cursor
        if commit:
            conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cursor.close()
        db_pool.release_conn(conn)


def fetch_dicts(cursor):
    columns = [c[0] for c in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def normalize_text(value):
    """Maiuscolo, senza accenti e punteggiatura: allineato a unaccent(upper(...)) lato SQL."""
    if not value:
        return ""
    text = unicodedata.normalize("NFKD", str(value))
    text = "".join(c for c in text if not unicodedata.combining(c)).upper()
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()
