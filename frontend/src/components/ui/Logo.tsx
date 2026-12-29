import { useId } from 'react'

/** The Nexora mark: an "N" drawn as a connected path with four nodes (operations, connected).
 *  Scales with `size`; the tile is part of the mark so it works on any background. */
export function Logo({ size = 36, className = '' }: { size?: number; className?: string }) {
  const gradient = useId() // several logos can be on one page, and a hidden one must not own the gradient
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      role="img"
      aria-label="Nexora AI"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c4dff" />
          <stop offset="1" stopColor="#2f6bea" />
        </linearGradient>
      </defs>
      <rect width="96" height="96" rx="22" fill={`url(#${gradient})`} />
      <path
        d="M30 68V30l36 36V28"
        fill="none"
        stroke="#ffffff"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="30" cy="68" r="6.5" fill="#ffffff" />
      <circle cx="30" cy="30" r="6.5" fill="#5b4bf0" stroke="#ffffff" strokeWidth="4" />
      <circle cx="66" cy="66" r="6.5" fill="#5b4bf0" stroke="#ffffff" strokeWidth="4" />
      <circle cx="66" cy="28" r="6.5" fill="#ffffff" />
    </svg>
  )
}