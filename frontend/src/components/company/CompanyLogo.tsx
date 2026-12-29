import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { accountApi } from '../../lib/api'
import type { Organization } from '../../lib/types'

const DEFAULT_COLOR = '#2fcb8b'

/** Picks black or white text for a background colour so the initial stays readable. */
export function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.6 ? '#000000' : '#ffffff'
}

/** The company's logo, or a tile with its first letter in the brand colour when it has none.
 *  The logo is fetched with the sign-in token (an <img src> can't send it) and cached per logo version. */
export default function CompanyLogo({ org, size = 36, className = '' }: { org: Organization; size?: number; className?: string }) {
  const version = org.logo_version
  const { data: blob } = useQuery({
    queryKey: ['org-logo', org.id, version],
    queryFn: accountApi.logoBlob,
    enabled: version !== null,
    staleTime: Infinity,
    retry: false,
  })
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob || typeof URL.createObjectURL !== 'function') return setUrl(null)
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])

  if (version !== null && url) {
    return (
      <img
        src={url}
        alt={`${org.name} logo`}
        width={size}
        height={size}
        className={`shrink-0 rounded-lg object-contain ${className}`}
        style={{ width: size, height: size }}
      />
    )
  }
  const bg = org.brand_color ?? DEFAULT_COLOR
  return (
    <div
      role="img"
      aria-label={`${org.name} logo`}
      className={`grid shrink-0 place-items-center rounded-lg font-semibold ${className}`}
      style={{ width: size, height: size, background: bg, color: readableOn(bg), fontSize: size * 0.45 }}
    >
      {org.name.trim().charAt(0).toUpperCase() || '?'}
    </div>
  )
}
