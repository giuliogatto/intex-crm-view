import { useEffect, useRef, useState } from 'react'
import { lookup } from '../api'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import VoiceButton, { VoiceStatus } from './VoiceButton'

const SEGMENT_SPLIT = /\s*(?:[,;.+]|\be poi\b|\bpoi\b|\bdopo\b|\bquindi\b|\binfine\b|\bpi[uù](?=\s|$)|\bvirgola\b|\bpunto\b)\s*/i
const FILLER = /^(?:prima|fase|e|poi|di|del|della|con|il|la|lo)$/i

/** 'stone wash 40 minuti pomice, poi used chimico' -> ['stone wash 40 minuti pomice', 'used chimico'] */
export function splitSegments(text) {
  return text
    .split(SEGMENT_SPLIT)
    .map((s) => s.trim())
    .filter((s) => s && !FILLER.test(s))
}

const normalize = (s) =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^\w\s]/g, ' ')

/** Le parole dettate che non compaiono nella fase scelta diventano la nota (es. "40 minuti pomice"). */
export function leftoverNote(segment, dsFase) {
  const faseTokens = new Set(normalize(dsFase).split(/\s+/).filter(Boolean))
  const words = segment.split(/\s+/).filter((w) => {
    const n = normalize(w).trim()
    return n && !faseTokens.has(n) && !FILLER.test(w)
  })
  return words.join(' ')
}

function SegmentSuggestions({ segment, onPick, onDismiss }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    lookup
      .fasi(segment, 4)
      .then((data) => !cancelled && setItems(data))
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [segment])

  return (
    <div className="segment-card">
      <div className="segment-head">
        <span className="segment-text">“{segment}”</span>
        <button type="button" className="btn-icon" onClick={onDismiss} aria-label="Scarta">
          ×
        </button>
      </div>
      {error && <div className="field-error">{error}</div>}
      {!items && !error && <div className="suggestion-empty">Ricerca fasi…</div>}
      {items && (
        <div className="chip-list">
          {items.map((f, idx) => (
            <button
              key={f.codice}
              type="button"
              className={`chip ${idx === 0 ? 'is-best' : ''}`}
              onClick={() =>
                onPick({
                  codice_fase: f.codice,
                  ds_fase: f.descrizione,
                  note: f.nota_suggerita ?? leftoverNote(segment, f.descrizione),
                })
              }
            >
              <span>{f.descrizione}</span>
              <small>{f.codice}</small>
            </button>
          ))}
          <button
            type="button"
            className="chip is-free"
            onClick={() => onPick({ codice_fase: null, ds_fase: segment.toUpperCase(), note: '' })}
          >
            Testo libero
          </button>
        </div>
      )}
    </div>
  )
}

export default function FasiEditor({ fasi, onChange }) {
  const [query, setQuery] = useState('')
  const [segments, setSegments] = useState([])
  const segmentId = useRef(0)

  const addSegments = (text) => {
    const parts = splitSegments(text)
    setSegments((prev) => [...prev, ...parts.map((text) => ({ id: ++segmentId.current, text }))])
  }

  const speech = useSpeechRecognition({ onResult: (text) => addSegments(text) })

  const removeSegment = (id) => setSegments((prev) => prev.filter((s) => s.id !== id))

  const pick = (segmentIdToRemove, fase) => {
    onChange([...fasi, fase])
    removeSegment(segmentIdToRemove)
  }

  const update = (idx, patch) => onChange(fasi.map((f, i) => (i === idx ? { ...f, ...patch } : f)))
  const remove = (idx) => onChange(fasi.filter((_, i) => i !== idx))
  const move = (idx, delta) => {
    const target = idx + delta
    if (target < 0 || target >= fasi.length) return
    const next = [...fasi]
    ;[next[idx], next[target]] = [next[target], next[idx]]
    onChange(next)
  }

  const submitQuery = () => {
    if (!query.trim()) return
    addSegments(query)
    setQuery('')
  }

  return (
    <div className="fasi-editor">
      {fasi.length === 0 && <div className="empty-hint">Nessuna fase. Dettale a voce o cercale per nome.</div>}
      <ol className="fasi-list">
        {fasi.map((fase, idx) => (
          <li key={idx} className="fase-row">
            <div className="fase-num">{idx + 1}</div>
            <div className="fase-body">
              <div className="fase-title">
                {fase.ds_fase}
                {fase.codice_fase ? (
                  <span className="code-badge">{fase.codice_fase}</span>
                ) : (
                  <span className="code-badge is-warning">fuori anagrafica</span>
                )}
              </div>
              <input
                className="input input-sm"
                value={fase.note || ''}
                placeholder="Note fase (es. 40' pomice, colore…)"
                onChange={(e) => update(idx, { note: e.target.value })}
              />
            </div>
            <div className="fase-actions">
              <button type="button" className="btn-icon" onClick={() => move(idx, -1)} disabled={idx === 0} aria-label="Sposta su">
                ↑
              </button>
              <button
                type="button"
                className="btn-icon"
                onClick={() => move(idx, 1)}
                disabled={idx === fasi.length - 1}
                aria-label="Sposta giù"
              >
                ↓
              </button>
              <button type="button" className="btn-icon is-danger" onClick={() => remove(idx)} aria-label="Rimuovi fase">
                ×
              </button>
            </div>
          </li>
        ))}
      </ol>

      {segments.map((s) => (
        <SegmentSuggestions
          key={s.id}
          segment={s.text}
          onPick={(fase) => pick(s.id, fase)}
          onDismiss={() => removeSegment(s.id)}
        />
      ))}

      {/* Niente <form> annidato: l'editor vive dentro il form della scheda. */}
      <div className="input-with-voice">
        <input
          type="search"
          className="input"
          value={query}
          placeholder="Aggiungi fase: es. stone wash, used chimico…"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submitQuery()
            }
          }}
          enterKeyHint="search"
        />
        <button type="button" className="btn btn-secondary" onClick={submitQuery} disabled={!query.trim()}>
          Cerca
        </button>
        <VoiceButton speech={speech} title="Detta le fasi" />
      </div>
      <VoiceStatus speech={speech} />
      <div className="field-hint">
        A voce puoi dettare più fasi separandole con “poi”: “stone wash 40 minuti pomice, poi used chimico, poi tinto”.
      </div>
    </div>
  )
}
