import { describe, expect, it } from 'vitest'
import { hostOf, normalizeWebAddress, safeHref } from './webaddress'

describe('normalizeWebAddress', () => {
  it('accepts full addresses and adds https to bare ones', () => {
    expect(normalizeWebAddress('https://example.com/policy.pdf')).toBe('https://example.com/policy.pdf')
    expect(normalizeWebAddress('  http://example.com/a?x=1  ')).toBe('http://example.com/a?x=1')
    expect(normalizeWebAddress('example.com/refunds')).toBe('https://example.com/refunds')
    expect(normalizeWebAddress('docs.example.co.in')).toBe('https://docs.example.co.in/')
  })

  it.each([
    '', '   ', 'javascript:alert(1)', 'mailto:a@b.com', 'ftp://example.com/x', 'file:///etc/passwd', 'data:text/html,hi',
    'http://user:pass@example.com/', 'localhost', 'http://localhost/admin', 'http://intranet/', 'two words.com', 'https://',
  ])('rejects %j', (bad) => {
    expect(normalizeWebAddress(bad)).toBeNull()
  })

  it('keeps an IPv6 or IP address for the server to judge', () => {
    expect(normalizeWebAddress('http://93.184.216.34/')).toBe('http://93.184.216.34/')
  })
})

describe('safeHref', () => {
  it('links only to http(s)', () => {
    expect(safeHref('https://example.com/a')).toBe('https://example.com/a')
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('data:text/html,x')).toBeNull()
    expect(safeHref(null)).toBeNull()
    expect(safeHref('nonsense')).toBeNull()
  })
})

describe('hostOf', () => {
  it('shows a short site name', () => {
    expect(hostOf('https://www.example.com/a/b')).toBe('example.com')
    expect(hostOf('')).toBe('')
  })
})