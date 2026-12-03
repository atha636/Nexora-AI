import { describe, expect, it } from 'vitest'
import { normalizePhone, telHref, whatsappHref } from './contact'

describe('normalizePhone', () => {
  it.each([
    ['98765 43210', '919876543210'],
    ['9876543210', '919876543210'],
    ['+91 98765-43210', '919876543210'],
    ['+91-(98765) 43210', '919876543210'],
    ['0091 98765 43210', '919876543210'],
    ['09876543210', '919876543210'],
    ['919876543210', '919876543210'],
    ['+1 415 555 2671', '14155552671'],
    ['+44 20 7946 0958', '442079460958'],
  ])('reads %s as %s', (raw, digits) => {
    expect(normalizePhone(raw)).toBe(digits)
  })

  it.each([[''], ['   '], [null], [undefined], ['call me'], ['98765abc43'], ['12345'], ['+1'], ['1234567'], ['+0 123 456 7890'], ['+91 98765 43210 99999 1']])('rejects %s', (raw) => {
    expect(normalizePhone(raw as string | null | undefined)).toBeNull()
  })

  it('uses another default country when asked', () => {
    expect(normalizePhone('4155552671', '1')).toBe('14155552671')
  })
})

describe('links', () => {
  it('builds a tel link', () => {
    expect(telHref('919876543210')).toBe('tel:+919876543210')
  })
  it('builds a WhatsApp link and encodes the message safely', () => {
    expect(whatsappHref('919876543210')).toBe('https://wa.me/919876543210')
    expect(whatsappHref('919876543210', '   ')).toBe('https://wa.me/919876543210')
    const url = whatsappHref('919876543210', 'Hi Priya & team!\nCall me? 100%')
    expect(url).toBe('https://wa.me/919876543210?text=Hi%20Priya%20%26%20team!%0ACall%20me%3F%20100%25')
    expect(new URL(url).searchParams.get('text')).toBe('Hi Priya & team!\nCall me? 100%')
  })
})