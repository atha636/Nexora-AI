import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '..')
const read = (f: string) => readFileSync(resolve(root, f), 'utf8')
const config = JSON.parse(read('vercel.json')) as { headers: { source: string; headers: { key: string; value: string }[] }[]; rewrites: { source: string; destination: string }[] }
const csp = (source: string) => config.headers.find((h) => h.source === source)!.headers.find((h) => h.key === 'Content-Security-Policy')!.value

describe('vercel.json', () => {
  it('allows the inline theme script by hash, so the policy stays strict and the script keeps working', () => {
    const inline = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(inline).toHaveLength(1) // a second inline script would need its own hash
    const hash = 'sha256-' + createHash('sha256').update(inline[0]).digest('base64')
    expect(csp('/((?!f/).*)')).toContain(`'${hash}'`) // if this fails, index.html changed: update the hash in vercel.json
    expect(csp('/f/(.*)')).toContain(`'${hash}'`)
  })

  it('forbids framing everywhere except the public form, which is meant to be embedded', () => {
    expect(csp('/((?!f/).*)')).toContain("frame-ancestors 'none'")
    expect(csp('/f/(.*)')).toContain('frame-ancestors *')
    const strict = config.headers.find((h) => h.source === '/((?!f/).*)')!
    expect(strict.headers.find((h) => h.key === 'X-Frame-Options')?.value).toBe('DENY')
    const embed = config.headers.find((h) => h.source === '/f/(.*)')!
    expect(embed.headers.find((h) => h.key === 'X-Frame-Options')).toBeUndefined()
  })

  it('never allows eval, plugins or foreign scripts, and sends every page to the app shell', () => {
    for (const source of ['/((?!f/).*)', '/f/(.*)']) {
      const value = csp(source)
      expect(value).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline|script-src[^;]*\*/)
      expect(value).toContain("object-src 'none'")
    }
    expect(config.rewrites).toEqual([{ source: '/(.*)', destination: '/index.html' }])
  })
})