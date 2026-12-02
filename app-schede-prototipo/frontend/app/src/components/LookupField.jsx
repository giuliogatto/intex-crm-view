import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import VoiceButton, { VoiceStatus } from './VoiceButton'

/**
 * Campo di selezione da anagrafica gestionale con ricerca testuale o vocale.
 * La voce compila la ricerca; la selezione resta sempre esplicita (tap sul suggerimento).
 */
export default function LookupField({
  label,
  placeholder,
  value,
  onSelect,
  search,
  searchKey = '',
  describe,
  searchOnEmpty = false,
  allowFreeText = false,
  hint,
  required = false,
}) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(!value)
  const [searched, setSearched] = useState(false)
  const requestId = useRef(0)
  const inputRef = useRef(null)
  const skipDebounce = useRef(false)

  useEffect(() => {
    setEditing(!value)
  }, [value])

  const runSearch = useCallback(
    async (text, alternatives = []) => {
      const id = ++requestId.current
      setLoading(true)
      setError(null)
      try {
        let results = await search(text)
        for (const alt of alternatives) {
          if (results.length) break
          results = await search(alt)
        }
        if (id === requestId.current) {
          setItems(results)
          setSearched(true)
        }
      } catch (err) {
        if (id === requestId.current) setError(err.message)
      } finally {
        if (id === requestId.current) setLoading(false)
      }
    },
    [search]
  )

  useEffect(() => {
    if (!editing) return
    if (skipDebounce.current) {
      skipDebounce.current = false
      return
    }
    if (!query.trim() && !searchOnEmpty) {
      setItems([])
      setSearched(false)
      return
    }
    const timer = setTimeout(() => runSearch(query), 250)
    return () => clearTimeout(timer)
  }, [query, editing, searchOnEmpty, searchKey, runSearch])

  const speech = useSpeechRecognition({
    onResult: (text, alternatives) => {
      skipDebounce.current = text !== query || !editing
      setEditing(true)
      setQuery(text)
      runSearch(text, alternatives)
    },
  })

  const choose = (item) => {
    onSelect(item)
    setEditing(false)
    setQuery('')
    setItems([])
  }

  if (value && !editing) {
    const d = describe(value)
    return (
      <div className="field">
        <label className="field-label">{label}</label>
        <div className="selected-card">
          <div className="selected-main">
            <div className="selected-title">{d.title}</div>
            {d.subtitle && <div className="selected-sub">{d.subtitle}</div>}
          </div>
          {d.code && <span className="code-badge">{d.code}</span>}
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              setEditing(true)
              setTimeout(() => inputRef.current?.focus(), 0)
            }}
          >
            Cambia
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="field">
      <label className="field-label">
        {label}
        {required && <span className="required">*</span>}
      </label>
      <div className="input-with-voice">
        <input
          ref={inputRef}
          type="search"
          className="input"
          value={query}
          placeholder={placeholder}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            if (items.length && query.trim()) choose(items[0])
          }}
          autoComplete="off"
          enterKeyHint="search"
        />
        <VoiceButton speech={speech} title={`Cerca ${label.toLowerCase()} a voce`} />
      </div>
      <VoiceStatus speech={speech} />
      {hint && <div className="field-hint">{hint}</div>}
      {value && (
        <button type="button" className="btn-link" onClick={() => setEditing(false)}>
          Annulla, mantieni {describe(value).title}
        </button>
      )}
      {error && <div className="field-error">{error}</div>}
      {!query.trim() && items.length > 0 && (
        <div className="chip-list quick-picks">
          {items.map((item, idx) => {
            const d = describe(item)
            return (
              <button key={`${d.code}-${idx}`} type="button" className="chip" onClick={() => choose(item)}>
                {d.code && d.code !== d.title ? (
                  <>
                    <span>{d.title}</span>
                    <small>{d.code}</small>
                  </>
                ) : (
                  <span>{d.title}</span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {query.trim() && (items.length > 0 || loading || searched) && (
        <ul className="suggestions">
          {loading && items.length === 0 && <li className="suggestion-empty">Ricerca…</li>}
          {items.map((item, idx) => {
            const d = describe(item)
            return (
              <li key={`${d.code}-${idx}`}>
                <button type="button" className={`suggestion ${idx === 0 ? 'is-best' : ''}`} onClick={() => choose(item)}>
                  <span className="suggestion-main">
                    <span className="suggestion-title">{d.title}</span>
                    {d.subtitle && <span className="suggestion-sub">{d.subtitle}</span>}
                  </span>
                  {d.code && <span className="code-badge">{d.code}</span>}
                </button>
              </li>
            )
          })}
          {!loading && searched && items.length === 0 && query && (
            <li className="suggestion-empty">Nessuna corrispondenza per “{query}”</li>
          )}
          {allowFreeText && query.trim() && (
            <li>
              <button type="button" className="suggestion is-free" onClick={() => choose({ codice: null, descrizione: query.trim() })}>
                <span className="suggestion-main">
                  <span className="suggestion-title">Usa “{query.trim()}” come testo libero</span>
                  <span className="suggestion-sub">Non collegato all'anagrafica gestionale</span>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
