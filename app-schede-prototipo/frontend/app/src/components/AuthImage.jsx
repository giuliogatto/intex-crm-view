import { useEffect, useState } from 'react'
import { loadAuthImage } from '../utils/images'

export default function AuthImage({ src, alt = '', className = '', onClick }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    setUrl(null)
    setFailed(false)
    loadAuthImage(src)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [src])

  if (failed) return <div className={`img-placeholder is-error ${className}`}>!</div>
  if (!url) return <div className={`img-placeholder ${className}`} />
  return <img src={url} alt={alt} className={className} onClick={onClick} loading="lazy" />
}
