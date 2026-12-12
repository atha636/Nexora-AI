import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import LeadViewSelect from './LeadViewSelect'

describe('LeadViewSelect', () => {
  it('explains the chosen view', () => {
    render(<LeadViewSelect value="own" onChange={() => {}} />)
    expect(screen.getByText(/Only leads assigned to them/)).toBeInTheDocument()
  })

  it('does not offer a view wider than yours', async () => {
    const onChange = vi.fn()
    render(<LeadViewSelect value="own" max="team" onChange={onChange} />)
    expect(screen.getByRole('option', { name: 'All leads' })).toBeDisabled()
    expect(screen.getByRole('option', { name: /My team/ })).toBeEnabled()
    await userEvent.selectOptions(screen.getByLabelText('Which leads can they see?'), 'team')
    expect(onChange).toHaveBeenCalledWith('team')
  })

  it('keeps showing a current value that is wider than yours (so it is not silently changed)', () => {
    render(<LeadViewSelect value="all" max="own" onChange={() => {}} />)
    expect(screen.getByRole('option', { name: 'All leads' })).toBeEnabled()
  })
})