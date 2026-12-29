import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { activateWaitingServiceWorker, registerServiceWorker } from '../../pwa/registerSW'

/** A thin bar at the top of the screen when a newer build has finished installing in the background.
 *  Reloading is the person's choice: nothing is force-refreshed out from under them mid-task. */
export default function UpdateBanner() {
  const [ready, setReady] = useState(false)
  const [reloading, setReloading] = useState(false)

  useEffect(() => {
    registerServiceWorker(() => setReady(true))
    let applied = false
    const onControllerChange = () => {
      if (applied) return
      applied = true
      window.location.reload()
    }
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange)
    return () => navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange)
  }, [])

  if (!ready) return null
  return (
    <div role="status" className="flex items-center justify-center gap-3 bg-brand/15 px-4 py-2 text-sm text-slate-100">
      <RefreshCw className="size-4 shrink-0" aria-hidden />
      <span>A new version of Nexora is ready.</span>
      <button
        type="button"
        disabled={reloading}
        onClick={() => {
          setReloading(true)
          activateWaitingServiceWorker()
        }}
        className="rounded-md bg-brand px-3 py-1 font-medium text-black hover:bg-electric disabled:opacity-60"
      >
        {reloading ? 'Reloading…' : 'Reload'}
      </button>
    </div>
  )
}