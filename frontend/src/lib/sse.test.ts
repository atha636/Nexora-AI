import { describe, expect, it } from 'vitest'
import { readEvents } from './sse'

function streamOf(...parts: string[]) {
  const enc = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(c) {
      parts.forEach((p) => c.enqueue(enc.encode(p)))
      c.close()
    },
  })
}

describe('readEvents', () => {
  it('parses events, ignores pings and survives chunks split mid-event', async () => {
    const got: unknown[] = []
    await readEvents(
      streamOf(': ping\n\ndata: {"type":"tok', 'en","text":"Hi"}\n\ndata: {"type":"done"}\n\n'),
      (e) => got.push(e),
    )
    expect(got).toEqual([{ type: 'token', text: 'Hi' }, { type: 'done' }])
  })

  it('skips malformed blocks and handles CRLF and a missing final blank line', async () => {
    const got: unknown[] = []
    await readEvents(streamOf('data: {oops\r\n\r\ndata: {"type":"start"}'), (e) => got.push(e))
    expect(got).toEqual([{ type: 'start' }])
  })
})