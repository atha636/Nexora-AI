import type { ReactNode } from 'react'
import { useInView } from '../../hooks/useInView'

/** Fades and slides its children in when scrolled into view. */
export function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
  const [ref, seen] = useInView<HTMLDivElement>(0.15)
  return (
    <div ref={ref} style={{ ['--d' as string]: `${delay}ms` }} className={`nx-reveal ${seen ? 'is-in' : ''} ${className}`}>
      {children}
    </div>
  )
}

/** A card with a soft brand glow that follows the cursor. */
export function GlowCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`nx-card rounded-xl ${className}`}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
        e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
      }}
    >
      <div className="relative">{children}</div>
    </div>
  )
}