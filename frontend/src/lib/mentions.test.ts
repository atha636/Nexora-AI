import { describe, expect, it } from 'vitest'
import { activeMention, insertMention, matchPeople, mentionIds, splitBody } from './mentions'

const people = [
  { id: '1', full_name: 'Eve Adams' },
  { id: '2', full_name: 'Eve' },
  { id: '3', full_name: 'Mo (Sales)' },
]

describe('mentions', () => {
  it('finds the @ being typed', () => {
    expect(activeMention('call @ev', 8)).toEqual({ start: 5, query: 'ev' })
    expect(activeMention('@', 1)).toEqual({ start: 0, query: '' })
    expect(activeMention('mail me@x.com', 13)).toBeNull() // an email address is not a mention
    expect(activeMention('hi @a\nb', 7)).toBeNull()
    expect(activeMention('no at here', 5)).toBeNull()
  })

  it('filters people and inserts a mention', () => {
    expect(matchPeople(people, 'adam').map((p) => p.id)).toEqual(['1'])
    expect(matchPeople(people, '').length).toBe(3)
    expect(matchPeople([{ id: 'a', full_name: 'Eve Adams' }, { id: 'm', full_name: 'Mo Mehta' }], 'm').map((p) => p.id)).toEqual(['m', 'a'])
    expect(insertMention('call @ev now', 5, 8, 'Eve Adams')).toEqual({ text: 'call @Eve Adams  now', caret: 16 })
  })

  it('reads mention ids from the text', () => {
    expect(mentionIds('ask @Eve Adams to call', people)).toEqual(['1']) // not Eve too
    expect(mentionIds('@Eve Adams and @Eve', people)).toEqual(['1', '2'])
    expect(mentionIds('@Eve, please', people)).toEqual(['2'])
    expect(mentionIds('@Evelyn', people)).toEqual([]) // a longer name is not a mention of Eve
    expect(mentionIds('thanks @Mo (Sales)!', people)).toEqual(['3'])
    expect(mentionIds('no mentions', people)).toEqual([])
  })

  it('splits text for highlighting, longest name first, with no HTML involved', () => {
    expect(splitBody('hi @Eve Adams, <b>x</b>', [{ name: 'Eve' }, { name: 'Eve Adams' }])).toEqual([
      { text: 'hi ', mention: false },
      { text: '@Eve Adams', mention: true },
      { text: ', <b>x</b>', mention: false },
    ])
    expect(splitBody('plain', [])).toEqual([{ text: 'plain', mention: false }])
    expect(splitBody('@Mo (Sales)', [{ name: 'Mo (Sales)' }])).toEqual([{ text: '@Mo (Sales)', mention: true }])
  })
})