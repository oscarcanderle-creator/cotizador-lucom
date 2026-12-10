'use client'

import { useSyncExternalStore } from 'react'

const KEY = 'pgl-tema-global'
const EVENT = 'pgl-tema-global-change'

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}

function snapshot() {
  return document.documentElement.dataset.theme === 'dark'
}

export function useTemaGlobal() {
  return useSyncExternalStore(subscribe, snapshot, () => false)
}

export function alternarTemaGlobal() {
    const next = snapshot() ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem(KEY, next) } catch {}
    window.dispatchEvent(new Event(EVENT))
}

export default function ThemeToggle() {
  const dark = useTemaGlobal()
  return (
    <button type="button" onClick={alternarTemaGlobal}
      aria-label={dark ? 'Activar modo claro' : 'Activar modo oscuro'}
      aria-pressed={dark}
      title={dark ? 'Modo claro' : 'Modo oscuro'}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/35 text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white">
      {dark ? (
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>
      ) : (
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M20.9 13.3A9 9 0 0 1 10.7 3.1 9 9 0 1 0 20.9 13.3Z"/></svg>
      )}
    </button>
  )
}
