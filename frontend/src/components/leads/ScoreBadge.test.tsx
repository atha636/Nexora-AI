import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ScoreBadge from './ScoreBadge'

describe('ScoreBadge', () => {
  it('shows the word and the number, not only a colour', () => {
    render(<ScoreBadge band="hot" score={82} />)
    expect(screen.getByText('Hot 82')).toBeInTheDocument()
  })
  it.each([
    ['warm', 'Warm 55'],
    ['cold', 'Cold 20'],
  ] as const)('labels %s leads', (band, text) => {
    render(<ScoreBadge band={band} score={Number(text.split(' ')[1])} />)
    expect(screen.getByText(text)).toBeInTheDocument()
  })
  it('shows nothing for won or lost leads', () => {
    const { container } = render(<ScoreBadge band="closed" score={0} />)
    expect(container).toBeEmptyDOMElement()
  })
})