/** Registers the service worker and reports an available update. Call once, at startup.
 *  No-ops outside a real browser context (tests, SSR) and never throws. */
export function registerServiceWorker(onUpdateReady: () => void): void {
  if (!('serviceWorker' in navigator) || import.meta.env.MODE === 'test') return
  const whenLoaded = (cb: () => void) => {
    // The module can finish evaluating after the page's load event already fired (common with a fast,
    // cached dev/preview server), so a plain addEventListener('load', ...) would then never run.
    if (document.readyState === 'complete') cb()
    else window.addEventListener('load', cb)
  }
  whenLoaded(async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js')
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing
        if (!installing) return
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) onUpdateReady()
        })
      })
      // Catches an update that finished installing while this tab was last closed.
      if (reg.waiting && navigator.serviceWorker.controller) onUpdateReady()
    } catch {
      /* offline-shell and install-to-home-screen simply won't be available; the app works fine without it */
    }
  })
}

export function activateWaitingServiceWorker(): void {
  navigator.serviceWorker?.getRegistration().then((reg) => {
    if (reg?.waiting) reg.waiting.postMessage('SKIP_WAITING')
  })
}