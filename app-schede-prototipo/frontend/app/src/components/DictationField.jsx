import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import VoiceButton, { VoiceStatus } from './VoiceButton'

/** Input/textarea libero: la dettatura viene accodata al testo esistente. */
export default function DictationField({ label, value, onChange, multiline = false, placeholder, rows = 4 }) {
  const speech = useSpeechRecognition({
    onResult: (text) => {
      const current = value || ''
      const sep = !current ? '' : multiline ? '\n' : ' '
      onChange(`${current}${sep}${text}`)
    },
  })

  const Tag = multiline ? 'textarea' : 'input'
  return (
    <div className="field">
      <label className="field-label">{label}</label>
      <div className={`input-with-voice ${multiline ? 'is-multiline' : ''}`}>
        <Tag
          className="input"
          value={value || ''}
          placeholder={placeholder}
          rows={multiline ? rows : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        <VoiceButton speech={speech} title={`Detta ${label.toLowerCase()}`} />
      </div>
      <VoiceStatus speech={speech} />
    </div>
  )
}
