import { useEffect, useRef, type ReactNode } from 'react'
import { prefersReducedMotion, useInView } from '../../hooks/useInView'
import { motionEnabled } from '../../lib/motion'

/** Fades and slides its children in when scrolled into view. */
export function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
  const [ref, seen] = useInView<HTMLDivElement>(0.15)
  return (
    <div ref={ref} style={{ ['--d' as string]: `${delay}ms` }} className={`nx-reveal ${seen ? 'is-in' : ''} ${className}`}>
      {children}
    </div>
  )
}

/** A card with a soft brand glow that follows the cursor, leaning towards it in 3D (mouse only). */
export function GlowCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`nx-card nx-tilt rounded-xl ${className}`}
      onPointerMove={(e) => {
        const el = e.currentTarget
        const r = el.getBoundingClientRect()
        const x = e.clientX - r.left
        const y = e.clientY - r.top
        el.style.setProperty('--mx', `${x}px`)
        el.style.setProperty('--my', `${y}px`)
        if (e.pointerType !== 'mouse' || !motionEnabled()) return
        el.style.setProperty('--rx', `${(0.5 - y / r.height) * 7}deg`)
        el.style.setProperty('--ry', `${(x / r.width - 0.5) * 7}deg`)
      }}
      onPointerLeave={(e) => {
        e.currentTarget.style.setProperty('--rx', '0deg')
        e.currentTarget.style.setProperty('--ry', '0deg')
      }}
    >
      <div className="relative [transform-style:preserve-3d]">{children}</div>
    </div>
  )
}

/** Starts lying back and stands upright as it scrolls up the screen. */
export function StandUp({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || prefersReducedMotion()) return
    const update = () => {
      const top = el.getBoundingClientRect().top
      const tilt = Math.min(Math.max((top - window.innerHeight * 0.25) / (window.innerHeight * 0.65), 0), 1)
      el.style.setProperty('--tilt', tilt.toFixed(3))
    }
    update()
    window.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
    }
  }, [])
  return (
    <div ref={ref} className="nx-stand">
      {children}
    </div>
  )
}

/** A thin bar showing how far down the page you are. */
export function ScrollProgress() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const update = (e?: Event) => {
      const target = e?.target instanceof HTMLElement ? e.target : document.documentElement
      const room = target.scrollHeight - target.clientHeight
      ref.current?.style.setProperty('--p', String(room > 0 ? Math.min(target.scrollTop / room, 1) : 0))
    }
    window.addEventListener('scroll', update, { passive: true, capture: true })
    return () => window.removeEventListener('scroll', update, { capture: true })
  }, [])
  return <div ref={ref} aria-hidden className="nx-progress fixed inset-x-0 top-0 z-40 h-0.5 bg-brand" />
}
