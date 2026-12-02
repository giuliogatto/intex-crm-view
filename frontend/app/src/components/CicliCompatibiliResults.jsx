import React, { useState } from 'react'
import { LIVELLO_HINT } from './cicliCompatibiliConstants'

/**
 * Campi differenza nascosti di default (poco rilevanti per ranking).
 * Include CAMPI_NEUTRI del backend (penalità 0) + altri poco utili in prima lettura.
 */
const DIFF_SECONDARIE = new Set([
  // CAMPI_NEUTRI (backend/cicli_compatibili.py)
  'codice_articolo',
  'codice_stagione',
  'codice_ciclo',
  'codice_ciclo_cli',
  'ds_ciclo_bolle_fat',
  // già nascosti in UI
  'note',
  'codice_reparto',
  'codice_linea',
])

const CAMPO_LABELS = {
  codice_articolo: 'Articolo',
  codice_stagione: 'Stagione',
  codice_ciclo: 'Cod. ciclo',
  codice_ciclo_cli: 'Ciclo cliente',
  codice_composizione: 'Composizione',
  codice_linea: 'Linea',
  ds_ciclo: 'Descrizione ciclo',
  ds_ciclo_bolle_fat: 'Desc. bolle/fatt.',
  note: 'Note',
  ds_applicazione: 'Applicazione',
  ds_ricamo: 'Ricamo',
  ds_stampa: 'Stampa',
  codice_reparto: 'Reparto',
  codice_gruppo: 'Gruppo',
  fase: 'Fase',
  nota_fase: 'Nota fase',
  unita_misura_fase: 'U.M. fase',
  macrofase: 'Macrofase',
}

function campoLabel(campo) {
  return CAMPO_LABELS[campo] || campo
}

function formatVal(v) {
  if (v == null || v === '') return '—'
  if (Array.isArray(v)) return v.filter(Boolean).join(' → ') || '—'
  return String(v)
}

function formatQty(n) {
  const v = Number(n) || 0
  return v.toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  })
}

function formatPrezzo(n) {
  if (n == null || n === '') return null
  const v = Number(n)
  if (!Number.isFinite(v)) return null
  return v.toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function flagOffertaLabel(prezzi) {
  if (!prezzi) return null
  const vis = String(prezzi.flag_visibile || '').toUpperCase()
  if (vis === 'S') return 'Accettata'
  if (vis === 'P') return 'Prototipo'
  if (prezzi.flag_prototipo === 'S' || prezzi.flag_prototipo === true) return 'Prototipo'
  return vis || null
}

function CompatPct({ value }) {
  const v = Number(value) || 0
  let tone = 'low'
  if (v >= 90) tone = 'high'
  else if (v >= 70) tone = 'mid'
  return (
    <span className={`pm-compat-pct pm-compat-pct--${tone}`} title={`${v}%`}>
      {v.toLocaleString('it-IT', { maximumFractionDigits: 1 })}%
    </span>
  )
}

function prezzoOrDash(n) {
  return formatPrezzo(n) ?? '—'
}

function PrezziCiclo({ prezzi, compact = false }) {
  if (!prezzi) {
    return compact ? null : <span className="pm-compat-empty">nessun prezzo</span>
  }
  const capo = prezzoOrDash(prezzi.prezzo_capo)
  const kg = prezzoOrDash(prezzi.prezzo_kg)
  const stato = flagOffertaLabel(prezzi)
  const fasce = (prezzi.fasce || []).filter((f) => Number(f.prezzo) > 0)
  // Capo e Kg sempre presenti (anche a 0/null → "—"); le fasce sono in aggiunta.
  const parts = [`Capo ${capo}`, `Kg ${kg}`]
  for (const f of fasce) {
    parts.push(`Fascia ${f.n}: ${formatPrezzo(f.prezzo)}`)
  }

  if (compact) {
    return (
      <span
        className="pm-compat-card__prezzi"
        title={[
          prezzi.codice_univoco != null ? `Cod. univoco ${prezzi.codice_univoco}` : null,
          stato,
          ...parts,
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        {parts.join(' · ')}
      </span>
    )
  }

  return (
    <div className="pm-prezzi-detail">
      <div className="pm-prezzi-detail__main">
        {prezzi.codice_univoco != null ? (
          <span>
            <em>Cod. univoco</em> {prezzi.codice_univoco}
          </span>
        ) : null}
        {stato ? (
          <>
          <br/>
          <span className={`pm-prezzi-flag pm-prezzi-flag--${String(stato).toLowerCase()}`}>
              {stato}
            </span>
          </>
        ) : null}
        <span>
          <em>Capo</em> {capo}
        </span>
        <span>
          <em>Kg</em> {kg}
        </span>
        {prezzi.valuta ? (
          <span>
            <em>Valuta</em> {prezzi.valuta}
          </span>
        ) : null}
      </div>
      {fasce.length ? (
        <ul className="pm-prezzi-fasce">
          {fasce.map((f) => (
            <li key={String(f.n)}>
              Fascia {f.n}
              {f.qta != null ? ` (≥${formatQty(f.qta)}${f.tq || ''})` : ''}
              {': '}
              <strong>{formatPrezzo(f.prezzo)}</strong>
              {f.tp ? ` (${f.tp})` : ''}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function DiffItems({ items, keyPrefix = '' }) {
  return (
    <ul className="pm-compat-chips pm-compat-chips--diff">
      {items.map((d, i) => (
        <li key={`${keyPrefix}${d.campo}-${i}`}>
          <span className="pm-compat-chip__field">{campoLabel(d.campo)}</span>
          {d.tipo ? <span className="pm-compat-chip__tipo">{d.tipo}</span> : null}
          <span className="pm-compat-chip__vals">
            {formatVal(d.input)}
            <span aria-hidden="true"> → </span>
            {formatVal(d.candidato)}
          </span>
          {d.penalita != null && Number(d.penalita) > 0 ? (
            <span className="pm-compat-chip__pen">−{d.penalita}</span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

function DiffList({ items }) {
  const [showMinor, setShowMinor] = useState(false)
  if (!items?.length) return <span className="pm-compat-empty">nessuna</span>

  const primary = []
  const secondary = []
  for (const d of items) {
    if (DIFF_SECONDARIE.has(d.campo)) secondary.push(d)
    else primary.push(d)
  }

  return (
    <div className="pm-compat-diff">
      {primary.length ? (
        <DiffItems items={primary} />
      ) : (
        <span className="pm-compat-empty">
          {secondary.length ? 'nessuna differenza rilevante' : 'nessuna'}
        </span>
      )}
      {secondary.length ? (
        <>
          <button
            type="button"
            className={`pm-compat-diff__toggle${showMinor ? ' is-open' : ''}`}
            aria-expanded={showMinor}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setShowMinor((v) => !v)
            }}
          >
            <span className="pm-compat-diff__toggle-arrow" aria-hidden="true" />
            {showMinor
              ? 'Nascondi info meno rilevanti'
              : `Mostra altre info meno rilevanti (${secondary.length})`}
          </button>
          {showMinor ? <DiffItems items={secondary} keyPrefix="sec-" /> : null}
        </>
      ) : null}
    </div>
  )
}

function SimiliList({ items }) {
  if (!items?.length) return <span className="pm-compat-empty">nessuna</span>
  return (
    <ul className="pm-compat-chips pm-compat-chips--simili">
      {items.map((s, i) => (
        <li key={`${s.campo}-${i}`}>
          <span className="pm-compat-chip__field">{campoLabel(s.campo)}</span>
          <span className="pm-compat-chip__vals">{formatVal(s.valore)}</span>
          {s.dettaglio ? <span className="pm-compat-chip__note">{s.dettaglio}</span> : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * Lista risultati cicli compatibili + slider livello (stile prezzi mancanti).
 */
export default function CicliCompatibiliResults({
  loading,
  error,
  compatibili = [],
  livello,
  soglia,
  onLivelloChange,
}) {
  return (
    <div className="pm-compat">
      <div className="pm-compat__head">
        <div className="pm-compat__title">
          <span className="pm-compat__badge">Cicli compatibili</span>
          <span className="pm-compat__meta">
            livello {livello} · {LIVELLO_HINT[livello] || ''}
            {soglia != null ? ` · soglia ${soglia}%` : ''}
            {!loading && !error ? ` · ${compatibili.length} risultati` : ''}
          </span>
          {!loading && !error && compatibili.length > 0 ? (
            <span className="pm-compat__hint">
              Clicca una riga per espandere o chiudere dettagli (differenze e similarità)
            </span>
          ) : null}
        </div>
        <label className="pm-compat__slider">
          <span>Livello ricerca</span>
          <input
            type="range"
            min={1}
            max={5}
            step={1}
            value={livello}
            disabled={loading}
            onChange={(e) => onLivelloChange(Number(e.target.value))}
            aria-label="Livello compatibilità"
          />
          <span className="pm-compat__slider-value">{livello}</span>
        </label>
      </div>

      {loading ? (
        <div className="pm-compat__loading">
          <div className="spinner spinner--sm" />
          <span>Aggiornamento cicli compatibili…</span>
        </div>
      ) : error ? (
        <p className="pm-compat__error">{error}</p>
      ) : compatibili.length === 0 ? (
        <p className="pm-compat__empty-msg">
          Nessun ciclo compatibile a questo livello. Abbassa lo slider per ampliare la ricerca.
        </p>
      ) : (
        <div className="pm-compat__list">
          {compatibili.map((item, i) => {
            const c = item.ciclo || {}
            const prezzi = item.prezzi || c.prezzi || null
            const desc = c.ds_ciclo || c.ds_articolo || ''
            const codiceUnivoco =
              prezzi?.codice_univoco != null && prezzi.codice_univoco !== ''
                ? String(prezzi.codice_univoco)
                : null
            const metaFields = [
              { label: 'Cod. univoco', value: codiceUnivoco },
              { label: 'Cliente', value: c.ragione_sociale || c.codice_cliente },
              { label: 'Articolo', value: c.codice_articolo },
              { label: 'Stagione', value: c.codice_stagione || c.ds_stagione },
              { label: 'Linea', value: c.codice_linea },
              { label: 'Composizione', value: c.codice_composizione },
            ].filter((f) => f.value)
            return (
              <details
                key={`${c.codice_cliente}-${c.codice_ciclo}-${c.codice_articolo}-${i}`}
                className="pm-compat-card"
              >
                <summary
                  className="pm-compat-card__summary"
                  title="Clicca per espandere o chiudere i dettagli"
                >
                  {/* Wrapper: flex su <summary> è inaffidabile nei browser */}
                  <div className="pm-compat-card__summary-inner">
                    <div className="pm-compat-card__row pm-compat-card__row--primary">
                      <span className="pm-compat-card__toggle" aria-hidden="true" />
                      <CompatPct value={item.compatibilita} />
                      <div className="pm-compat-card__identity">
                        <span className="pm-compat-card__ciclo" title={c.codice_ciclo || ''}>
                          {c.codice_ciclo || 'Ciclo'}
                          {codiceUnivoco ? (
                            <span className="pm-compat-card__univoco-inline" title={`Cod. univoco ${codiceUnivoco}`}>
                              {' '}
                              · #{codiceUnivoco}
                            </span>
                          ) : null}
                        </span>
                        {desc ? (
                          <span className="pm-compat-card__desc" title={desc}>
                            {desc}
                          </span>
                        ) : null}
                      </div>
                      <PrezziCiclo prezzi={prezzi} compact />
                      <span className="pm-compat-card__expand-label">Dettagli</span>
                    </div>
                    {metaFields.length ? (
                      <div className="pm-compat-card__row pm-compat-card__row--meta">
                        {metaFields.map((f) => (
                          <span key={f.label} className="pm-compat-card__meta-item">
                            <em>{f.label}</em>
                            <strong title={String(f.value)}>{f.value}</strong>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </summary>
                <div className="pm-compat-card__body">
                  <div className="pm-compat-card__block pm-compat-card__block--diff">
                    <h4>Differenze</h4>
                    <DiffList items={item.differenze} />
                  </div>
                  <div className="pm-compat-card__block">
                    <h4>Similarità</h4>
                    <SimiliList items={item.simili} />
                  </div>
                  <div className="pm-compat-card__block">
                    <h4>Prezzi offerta</h4>
                    <PrezziCiclo prezzi={prezzi} />
                  </div>
                  <div className="pm-compat-card__block">
                    <h4>Fasi candidato</h4>
                    {c.fasi?.length ? (
                      <ol className="pm-compat-fasi">
                        {c.fasi.map((f, fi) => (
                          <li key={fi}>{f}</li>
                        ))}
                      </ol>
                    ) : (
                      <span className="pm-compat-empty">nessuna</span>
                    )}
                  </div>
                </div>
              </details>
            )
          })}
        </div>
      )}
    </div>
  )
}

