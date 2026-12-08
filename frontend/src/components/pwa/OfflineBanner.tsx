import { WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'

/** Nexora needs the network for everything except its own shell (see public/sw.js), so this says so
 *  plainly rather than letting requests fail silently. */
export default function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  if (online) return null
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-2 text-sm text-amber-200">
      <WifiOff className="size-4 shrink-0" aria-hidden />
      You’re offline. The app is open, but nothing can be loaded or saved until you’re back online.
    </div>
  )
}