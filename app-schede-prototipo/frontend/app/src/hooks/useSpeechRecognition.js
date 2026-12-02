import { useCallback, useEffect, useRef, useState } from 'react'

const SpeechRecognitionImpl =
  typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null

export const speechSupported = Boolean(SpeechRecognitionImpl)

const ERROR_MESSAGES = {
  'not-allowed': 'Permesso microfono negato. Abilitalo dalle impostazioni del browser.',
  'service-not-allowed': 'Riconoscimento vocale non disponibile (serve HTTPS).',
  'no-speech': 'Non ho sentito nulla, riprova.',
  'audio-capture': 'Nessun microfono disponibile.',
  network: 'Riconoscimento vocale non raggiungibile: controlla la connessione.',
}

/**
 * Web Speech API (su Android Chrome usa il riconoscimento Google).
 * onResult(transcript, alternatives) viene chiamato una volta a fine frase.
 */
export function useSpeechRecognition({ onResult, lang = 'it-IT' } = {}) {
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState(null)
  const recognitionRef = useRef(null)
  const onResultRef = useRef(onResult)

  useEffect(() => {
    onResultRef.current = onResult
  }, [onResult])

  useEffect(() => () => recognitionRef.current?.abort(), [])

  const start = useCallback(() => {
    if (!SpeechRecognitionImpl) {
      setError('Il riconoscimento vocale non è supportato da questo browser.')
      return
    }
    recognitionRef.current?.abort()
    const recognition = new SpeechRecognitionImpl()
    recognition.lang = lang
    recognition.interimResults = true
    recognition.maxAlternatives = 3
    recognition.continuous = false

    let finalText = ''
    let alternatives = []

    recognition.onstart = () => {
      setError(null)
      setInterim('')
      setListening(true)
    }
    recognition.onresult = (event) => {
      let interimText = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) {
          finalText = `${finalText} ${result[0].transcript}`.trim()
          alternatives = Array.from(result)
            .slice(1)
            .map((alt) => alt.transcript.trim())
            .filter(Boolean)
        } else {
          interimText += result[0].transcript
        }
      }
      setInterim(`${finalText} ${interimText}`.trim())
    }
    recognition.onerror = (event) => {
      if (event.error !== 'aborted') {
        setError(ERROR_MESSAGES[event.error] || `Errore riconoscimento vocale: ${event.error}`)
      }
    }
    recognition.onend = () => {
      setListening(false)
      setInterim('')
      recognitionRef.current = null
      if (finalText) onResultRef.current?.(finalText, alternatives)
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch (err) {
      setError(err.message)
    }
  }, [lang])

  const stop = useCallback(() => recognitionRef.current?.stop(), [])

  const toggle = useCallback(() => (recognitionRef.current ? stop() : start()), [start, stop])

  return { listening, interim, error, start, stop, toggle, supported: speechSupported }
}
