import { useEffect, useState } from 'react'

const currentPath = () => window.location.hash.replace(/^#/, '') || '/'

export function navigate(path) {
  window.location.hash = path
  window.scrollTo(0, 0)
}

export function useRoute() {
  const [path, setPath] = useState(currentPath)
  useEffect(() => {
    const onChange = () => setPath(currentPath())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return path
}

export function matchRoute(path) {
  let m
  if (path === '/nuova') return { name: 'nuova' }
  if ((m = path.match(/^\/scheda\/(\d+)\/modifica$/))) return { name: 'modifica', id: Number(m[1]) }
  if ((m = path.match(/^\/scheda\/(\d+)$/))) return { name: 'scheda', id: Number(m[1]) }
  return { name: 'lista' }
}
