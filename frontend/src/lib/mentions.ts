/** @mention helpers. A mention is the text "@Full Name"; the server re-checks every id, so this is only for the UI. */

export interface Person {
  id: string
  full_name: string
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The "@que" being typed right before the caret, or null. The @ must start the text or follow a space. */
export function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  if (at > 0 && !/\s/.test(before[at - 1])) return null
  const query = before.slice(at + 1)
  if (query.length > 30 || /[\n@]/.test(query)) return null
  return { start: at, query }
}

/** People whose name contains the query. Names with a word that starts with it come first ("@m" finds Mo before Adams). */
export function matchPeople<T extends Person>(people: T[], query: string, limit = 5): T[] {
  const q = query.trim().toLowerCase()
  const rank = (p: T) => (p.full_name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) ? 0 : 1)
  return people
    .filter((p) => p.full_name.toLowerCase().includes(q))
    .map((p, i) => ({ p, i, r: rank(p) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.p)
    .slice(0, limit)
}

export function insertMention(text: string, start: number, caret: number, name: string) {
  const next = `${text.slice(0, start)}@${name} ${text.slice(caret)}`
  return { text: next, caret: start + name.length + 2 }
}

const nameRe = (name: string, flags = 'u') => new RegExp(`(^|\\s)@${escape(name)}(?![\\p{L}\\p{N}])`, flags)

/** Who is still mentioned in the text. Deleting the "@Name" from the text drops the mention.
 *  Longer names claim their text first, so "@Eve Adams" does not also mention a teammate called "Eve". */
export function mentionIds(body: string, people: Person[]): string[] {
  let rest = body
  const found = new Set<string>()
  for (const p of [...people].sort((a, b) => b.full_name.length - a.full_name.length)) {
    const re = nameRe(p.full_name, 'gu')
    if (re.test(rest)) {
      found.add(p.id)
      rest = rest.replace(nameRe(p.full_name, 'gu'), '$1 ')
    }
  }
  return people.filter((p) => found.has(p.id)).map((p) => p.id)
}

export interface Piece {
  text: string
  mention: boolean
}

/** Cuts a note into plain and @mention pieces, so mentions can be highlighted without any HTML. */
export function splitBody(body: string, mentions: { name: string }[]): Piece[] {
  if (!mentions.length) return [{ text: body, mention: false }]
  const names = [...mentions].sort((a, b) => b.name.length - a.name.length).map((m) => escape(m.name))
  const re = new RegExp(`(^|\\s)(@(?:${names.join('|')}))(?![\\p{L}\\p{N}])`, 'gu')
  const out: Piece[] = []
  let last = 0
  for (const m of body.matchAll(re)) {
    const start = (m.index ?? 0) + m[1].length
    if (start > last) out.push({ text: body.slice(last, start), mention: false })
    out.push({ text: m[2], mention: true })
    last = start + m[2].length
  }
  if (last < body.length) out.push({ text: body.slice(last), mention: false })
  return out.length ? out : [{ text: body, mention: false }]
}