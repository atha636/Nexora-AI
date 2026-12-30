import { motionEnabled } from './motion'

/** A short burst of confetti for the moments worth marking: a sale recorded, an email approved. Decorative only. */
export function celebrate() {
  if (!motionEnabled() || typeof Element.prototype.animate !== 'function') return
  const layer = document.createElement('div')
  layer.setAttribute('aria-hidden', 'true')
  layer.className = 'pointer-events-none fixed inset-0 z-[70] overflow-hidden'
  document.body.appendChild(layer)
  const colors = ['var(--color-brand)', 'var(--color-electric)', 'var(--series-2)', 'var(--text)']
  for (let i = 0; i < 60; i++) {
    const bit = document.createElement('span')
    bit.style.cssText = `position:absolute;left:50%;top:42%;width:${5 + (i % 4) * 2}px;height:${8 + (i % 3) * 3}px;border-radius:2px;background:${colors[i % colors.length]}`
    layer.appendChild(bit)
    const angle = (i / 60) * Math.PI * 2 + Math.random() * 0.5
    const reach = 120 + Math.random() * 260
    const x = Math.cos(angle) * reach
    const y = Math.sin(angle) * reach - 120
    bit.animate(
      [
        { transform: 'translate3d(0,0,0) rotateX(0) rotateZ(0)', opacity: 1 },
        { transform: `translate3d(${x}px,${y}px,0) rotateX(360deg) rotateZ(${x}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate3d(${x * 1.15}px,${y + 260}px,0) rotateX(720deg) rotateZ(${x * 2}deg)`, opacity: 0 },
      ],
      { duration: 1300 + Math.random() * 500, easing: 'cubic-bezier(0.15,0.6,0.35,1)', fill: 'forwards' },
    )
  }
  setTimeout(() => layer.remove(), 2000)
}
