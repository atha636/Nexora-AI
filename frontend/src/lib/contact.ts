/** Phone numbers typed by people come in every shape: "98765 43210", "+91-98765-43210", "(0)98765 43210".
 *  These helpers turn them into links that open the dialer or WhatsApp, and refuse anything that cannot be a number. */

/** Digits with the country code, or null if this cannot be a real phone number. A bare 10-digit number gets `defaultCountry`. */
export function normalizePhone(raw: string | null | undefined, defaultCountry = '91'): string | null {
  if (!raw) return null
  const text = raw.trim()
  if (!/^[+\d\s().\-]+$/.test(text)) return null // letters or symbols: not a number
  const international = text.startsWith('+') || text.replace(/\s/g, '').startsWith('00')
  let digits = text.replace(/\D/g, '')
  if (text.replace(/\s/g, '').startsWith('00')) digits = digits.slice(2)
  if (!international) {
    if (digits.length === 11 && digits.startsWith('0')) digits = defaultCountry + digits.slice(1) // 098765 43210
    else if (digits.length === 10) digits = defaultCountry + digits
    else if (digits.length === 12 && digits.startsWith(defaultCountry)) digits = digits // 91 98765 43210
    else if (digits.length < 11) return null
  }
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return null // E.164 allows at most 15 digits
  return digits
}

export const telHref = (digits: string) => `tel:+${digits}`

export function whatsappHref(digits: string, text?: string): string {
  const base = `https://wa.me/${digits}`
  return text && text.trim() ? `${base}?text=${encodeURIComponent(text.trim())}` : base
}