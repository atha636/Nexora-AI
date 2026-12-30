import { useSyncExternalStore } from 'react'
import { prefersReducedMotion } from '../hooks/useInView'

/** One switch for every animation in the app, remembered in this browser. "Reduce motion" on the device always wins. */
const KEY = 'nexora-motion'
const listeners = new Set<() => void>()

function stored() {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

let chosen = stored()

function apply() {
  if (chosen) delete document.documentElement.dataset.motion
  else document.documentElement.dataset.motion = 'off'
}
apply()

export function setMotion(on: boolean) {
  chosen = on
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // private windows: the choice simply lasts until the page is closed
  }
  apply()
  listeners.forEach((notify) => notify())
}

export const motionEnabled = () => chosen && !prefersReducedMotion()

export function useMotion() {
  return useSyncExternalStore((notify) => {
    listeners.add(notify)
    return () => listeners.delete(notify)
  }, motionEnabled)
}
