export function MicIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export default function VoiceButton({ speech, title = 'Detta a voce', className = '' }) {
  if (!speech.supported) return null
  return (
    <button
      type="button"
      className={`voice-btn ${speech.listening ? 'is-listening' : ''} ${className}`}
      onClick={speech.toggle}
      title={speech.listening ? 'Ferma ascolto' : title}
      aria-label={speech.listening ? 'Ferma ascolto' : title}
      aria-pressed={speech.listening}
    >
      <MicIcon />
    </button>
  )
}

export function VoiceStatus({ speech }) {
  if (speech.listening) {
    return (
      <div className="voice-status is-listening">
        <span className="rec-dot" /> {speech.interim || 'In ascolto…'}
      </div>
    )
  }
  if (speech.error) return <div className="voice-status is-error">{speech.error}</div>
  return null
}
