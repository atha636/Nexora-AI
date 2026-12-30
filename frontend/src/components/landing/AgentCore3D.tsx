import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../../hooks/useInView'
import { useMotion } from '../../lib/motion'
import { edges, project, rotate, spherePoints, type Vec } from './scene'

const TOOLS = ['search_leads', 'draft_email', 'search_documents', 'query_analytics', 'request_approval']
const RINGS = [
  { radius: 1.28, tilt: 0.42, speed: 0.55 },
  { radius: 1.44, tilt: -0.3, speed: -0.38 },
]

/**
 * The agent drawn as a turning 3D network, with its tools in orbit. Plain canvas, no 3D library.
 * It leans towards the pointer, stops when off screen or paused, and is a single still frame when the
 * visitor has asked for reduced motion. Decorative: the same tools are listed as text further down.
 */
export default function AgentCore3D({ labels = true }: { labels?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const paused = !useMotion()
  const pausedRef = useRef(paused)
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext?.('2d')
    if (!canvas || !ctx) return

    const still = prefersReducedMotion()
    const points = spherePoints(window.innerWidth < 640 ? 90 : 150)
    const links = edges(points, window.innerWidth < 640 ? 0.46 : 0.36)
    const pointer = { x: 0, y: 0 }
    const lean = { x: 0, y: 0 }
    let width = 0
    let height = 0
    let time = 4 // a starting angle that shows the labels well in the still frame
    let last = 0
    let frame = 0
    let visible = true

    const draw = () => {
      const style = getComputedStyle(canvas)
      const brand = style.getPropertyValue('--color-brand').trim() || '#2fcb8b'
      const panel = style.getPropertyValue('--color-navy-900').trim() || '#0f110f'
      const text = style.getPropertyValue('--text').trim() || '#eceeec'
      const radius = Math.min(width, height) * 0.29
      const cx = width / 2
      const cy = height / 2
      const yaw = time * 0.22 + lean.x * 0.6
      const pitch = -0.28 + lean.y * 0.35
      const at = (v: Vec) => {
        const r = rotate(v, yaw, pitch)
        const p = project(r, radius)
        return { x: cx + p.x, y: cy + p.y, k: p.k, z: r[2] }
      }
      ctx.clearRect(0, 0, width, height)

      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.5)
      glow.addColorStop(0, brand)
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 0.16
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, width, height)

      const projected = points.map(at)
      ctx.strokeStyle = brand
      ctx.fillStyle = brand
      ctx.lineWidth = 1
      links.forEach(([a, b], i) => {
        const p = projected[a]
        const q = projected[b]
        const depth = (p.z + q.z + 2) / 4 // 0 at the back, 1 at the front
        ctx.globalAlpha = 0.05 + depth * depth * 0.4
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(q.x, q.y)
        ctx.stroke()
        if (i % 17 === 0) {
          const t = (time * 0.6 + i * 0.137) % 1 // a packet of data travelling along the edge
          ctx.globalAlpha = 0.25 + depth * 0.75
          ctx.beginPath()
          ctx.arc(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, 1.8 * p.k, 0, Math.PI * 2)
          ctx.fill()
        }
      })
      projected.forEach((p) => {
        ctx.globalAlpha = 0.2 + ((p.z + 1) / 2) * 0.8
        ctx.beginPath()
        ctx.arc(p.x, p.y, 1.5 * p.k, 0, Math.PI * 2)
        ctx.fill()
      })

      for (const ring of RINGS) {
        ctx.globalAlpha = 0.22
        ctx.beginPath()
        for (let s = 0; s <= 90; s++) {
          const a = (s / 90) * Math.PI * 2
          const p = at([Math.cos(a) * ring.radius, Math.sin(a) * ring.radius * Math.sin(ring.tilt), Math.sin(a) * ring.radius * Math.cos(ring.tilt)])
          if (s === 0) ctx.moveTo(p.x, p.y)
          else ctx.lineTo(p.x, p.y)
        }
        ctx.stroke()
      }

      const mono = style.getPropertyValue('--font-mono') || 'monospace'
      ;(labels ? TOOLS : []).map((name, i) => {
        const ring = RINGS[i % RINGS.length]
        const a = (i / TOOLS.length) * Math.PI * 2 + time * ring.speed
        return { name, ...at([Math.cos(a) * ring.radius, Math.sin(a) * ring.radius * Math.sin(ring.tilt), Math.sin(a) * ring.radius * Math.cos(ring.tilt)]) }
      })
        .sort((a, b) => a.z - b.z)
        .forEach((l) => {
          const size = Math.min(Math.max(9, 10.5 * l.k), 14)
          ctx.font = `500 ${size}px ${mono}`
          const w = ctx.measureText(l.name).width + size * 1.6
          const x = Math.min(Math.max(l.x - w / 2, 2), width - w - 2) // never cut off at the edges
          const h = size * 2.1
          ctx.globalAlpha = l.z < 0 ? 0.45 : 1
          ctx.fillStyle = panel
          ctx.strokeStyle = brand
          ctx.beginPath()
          if (ctx.roundRect) ctx.roundRect(x, l.y - h / 2, w, h, h / 2)
          else ctx.rect(x, l.y - h / 2, w, h)
          ctx.fill()
          ctx.stroke()
          ctx.fillStyle = text
          ctx.textBaseline = 'middle'
          ctx.fillText(l.name, x + size * 0.8, l.y + 0.5)
        })
      ctx.globalAlpha = 1
    }

    const resize = () => {
      const box = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = box.width
      height = box.height
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw()
    }
    const loop = (now: number) => {
      const dt = Math.min((now - (last || now)) / 1000, 0.05)
      last = now
      if (!pausedRef.current) {
        time += dt
        lean.x += (pointer.x - lean.x) * 0.06
        lean.y += (pointer.y - lean.y) * 0.06
      }
      draw() // also while paused, so a theme change still repaints
      frame = visible ? requestAnimationFrame(loop) : 0
    }
    const move = (e: PointerEvent) => {
      pointer.x = e.clientX / window.innerWidth - 0.5
      pointer.y = e.clientY / window.innerHeight - 0.5
    }

    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    sizes?.observe(canvas)
    resize()
    let seen: IntersectionObserver | null = null
    let theme: MutationObserver | null = null
    if (still) {
      theme = new MutationObserver(draw)
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    } else {
      window.addEventListener('pointermove', move, { passive: true })
      if (typeof IntersectionObserver !== 'undefined') {
        seen = new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting
          if (visible && !frame) {
            last = 0
            frame = requestAnimationFrame(loop)
          }
        })
        seen.observe(canvas)
      }
      frame = requestAnimationFrame(loop) // browsers already stop this in a hidden tab
    }
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      sizes?.disconnect()
      seen?.disconnect()
      theme?.disconnect()
    }
  }, [labels])

  return <canvas ref={ref} aria-hidden className="block aspect-square w-full" />
}
