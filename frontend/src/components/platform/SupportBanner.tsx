import { Eye } from 'lucide-react'
import { useEffect, useState } from 'react'
import { platformApi, supportStore } from '../../lib/api'
import { useAuth } from '../../lib/auth'

/** Shown on every screen while a platform operator is looking at a company. Exit ends the session on the server. */
export default function SupportBanner() {
  const { user } = useAuth()
  const support = user?.support
  const [now, setNow] = useState(() => Date.now())
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [])
  if (!support) return null
  const minutes = Math.max(0, Math.ceil((new Date(support.expires_at).getTime() - now) / 60_000))
  const exit = async () => {
    setLeaving(true)
    try {
      await platformApi.endView(support.session_id)
    } catch {
      /* it expires by itself either way */
    }
    supportStore.clear()
    window.location.assign('/platform')
  }
  return (
    <div role="status" className="print:hidden flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-500 px-4 py-2 text-sm font-medium text-black">
      <Eye className="h-4 w-4" aria-hidden />
      <span>Viewing {user.organization.name} as support · read-only · {minutes > 0 ? `ends in ${minutes} min` : 'ending now'}</span>
      <button onClick={exit} disabled={leaving} className="rounded-md bg-black/80 px-3 py-0.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-60">
        {leaving ? 'Leaving…' : 'Exit'}
      </button>
    </div>
  )
}