import { Pause, Play } from 'lucide-react'
import { prefersReducedMotion } from '../../hooks/useInView'
import { setMotion, useMotion } from '../../lib/motion'

/** Turns every animation on or off. Hidden when the device already asks for reduced motion. */
export function MotionToggle({ className = '' }: { className?: string }) {
  const on = useMotion()
  if (prefersReducedMotion()) return null
  return (
    <button
      type="button"
      onClick={() => setMotion(!on)}
      aria-label="Pause motion"
      aria-pressed={!on}
      title={on ? 'Pause motion' : 'Play motion'}
      className={`cursor-pointer rounded-md p-2 text-slate-400 hover:bg-navy-700 hover:text-white ${className}`}
    >
      {on ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="h-5 w-5" aria-hidden />}
    </button>
  )
}
