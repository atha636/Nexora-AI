/** Tidies an address someone typed or pasted. Returns null when it cannot be a public web address.
 *  The server checks again and is the real gatekeeper; this just gives instant feedback. */
export function normalizeWebAddress(raw: string): string | null {
  let s = raw.trim()
  if (!s || /\s/.test(s)) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/]*\.[^/]*:\d+/.test(s)) return null // mailto:, javascript: and friends
    s = `https://${s}`
  }
  let url: URL
  try {
    url = new URL(s)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  if (!url.hostname.includes('.') && !url.hostname.includes(':')) return null // "localhost", "intranet"
  return url.toString()
}

/** Only ever link to http(s) addresses, whatever is stored. */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

export function hostOf(url: string | null | undefined): string {
  try {
    return new URL(url ?? '').hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}