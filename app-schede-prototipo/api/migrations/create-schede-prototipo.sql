-- ============================================================
-- Migration: create-schede-prototipo.sql
-- Scopo: schede prototipo (ricetta → prototipo → campionario → produzione)
-- Applicata automaticamente all'avvio di schede-api (idempotente).
--
-- Nessuna FK verso cicli_clienti / articoli_cliente / fasi_lavoro:
-- l'import CSV fa TRUNCATE di quelle tabelle. Codici e descrizioni
-- vengono copiati sulla scheda al momento della selezione.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TABLE IF NOT EXISTS schede_prototipo (
    id                    SERIAL PRIMARY KEY,
    -- Convenzione gestionale: {codice_cliente}_{progressivo 4 cifre}_{revisione 2 cifre}
    codice_ciclo_interno  VARCHAR(100) NOT NULL UNIQUE,
    progressivo           INTEGER      NOT NULL,
    revisione             INTEGER      NOT NULL DEFAULT 1,
    codice_archiviazione  VARCHAR(50),
    data_scheda           DATE         NOT NULL DEFAULT CURRENT_DATE,
    codice_cliente        VARCHAR(50)  NOT NULL,
    ragione_sociale       VARCHAR(255),
    codice_articolo       VARCHAR(100),
    ds_articolo           VARCHAR(255),
    tessuto               VARCHAR(255),
    descrizione           TEXT,
    codice_stagione       VARCHAR(50),
    stato                 VARCHAR(20)  NOT NULL DEFAULT 'ricetta'
                          CHECK (stato IN ('ricetta', 'prototipo', 'approvato', 'campionario', 'produzione', 'annullato')),
    codice_ciclo_gestionale VARCHAR(100),
    note                  TEXT,
    versione              INTEGER      NOT NULL DEFAULT 1,
    created_by            INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_by_username   VARCHAR(255),
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_by            INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by_username   VARCHAR(255),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    deleted_at            TIMESTAMPTZ,
    UNIQUE (codice_cliente, progressivo, revisione)
);

CREATE INDEX IF NOT EXISTS idx_schede_prototipo_cliente ON schede_prototipo (codice_cliente);
CREATE INDEX IF NOT EXISTS idx_schede_prototipo_stagione ON schede_prototipo (codice_stagione);
CREATE INDEX IF NOT EXISTS idx_schede_prototipo_updated ON schede_prototipo (updated_at DESC);

CREATE TABLE IF NOT EXISTS schede_prototipo_fasi (
    id           SERIAL PRIMARY KEY,
    scheda_id    INTEGER NOT NULL REFERENCES schede_prototipo(id) ON DELETE CASCADE,
    sequenza     INTEGER NOT NULL,
    codice_fase  VARCHAR(50),
    ds_fase      VARCHAR(255) NOT NULL,
    note         TEXT
);

CREATE INDEX IF NOT EXISTS idx_schede_prototipo_fasi_scheda ON schede_prototipo_fasi (scheda_id, sequenza);

CREATE TABLE IF NOT EXISTS schede_prototipo_foto (
    id                   SERIAL PRIMARY KEY,
    scheda_id            INTEGER NOT NULL REFERENCES schede_prototipo(id) ON DELETE CASCADE,
    tipo                 VARCHAR(20) NOT NULL DEFAULT 'prototipo'
                         CHECK (tipo IN ('riferimento', 'ricetta', 'prototipo', 'campionario', 'altro')),
    filename             VARCHAR(255) NOT NULL,
    thumb_filename       VARCHAR(255),
    mime_type            VARCHAR(100),
    size_bytes           INTEGER,
    width                INTEGER,
    height               INTEGER,
    didascalia           TEXT,
    uploaded_by          INTEGER REFERENCES users(id) ON DELETE SET NULL,
    uploaded_by_username VARCHAR(255),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at           TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_schede_prototipo_foto_scheda ON schede_prototipo_foto (scheda_id);

-- Snapshot completo della scheda a ogni salvataggio.
CREATE TABLE IF NOT EXISTS schede_prototipo_versioni (
    id                   SERIAL PRIMARY KEY,
    scheda_id            INTEGER NOT NULL REFERENCES schede_prototipo(id) ON DELETE CASCADE,
    versione             INTEGER NOT NULL,
    azione               VARCHAR(30) NOT NULL,
    campi_modificati     TEXT[] NOT NULL DEFAULT '{}',
    snapshot             JSONB NOT NULL,
    changed_by           INTEGER REFERENCES users(id) ON DELETE SET NULL,
    changed_by_username  VARCHAR(255),
    changed_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (scheda_id, versione)
);
