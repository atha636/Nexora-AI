/** Reads a server-sent-event stream and calls `onEvent` with each JSON payload. Comment lines (": ping") are ignored. */
export async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (event: Record<string, unknown>) => void): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const flush = (block: string) => {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
    if (!data) return
    try {
      onEvent(JSON.parse(data))
    } catch {
      /* a malformed block is skipped rather than breaking the whole answer */
    }
  }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
    let at: number
    while ((at = buffer.indexOf('\n\n')) !== -1) {
      flush(buffer.slice(0, at))
      buffer = buffer.slice(at + 2)
    }
  }
  if (buffer.trim()) flush(buffer)
}