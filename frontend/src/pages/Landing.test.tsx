import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: null as null | { full_name: string } }))
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: auth.user }) }))

import Landing from './Landing'

// jsdom has no canvas; the 3D scene simply does not draw there
HTMLCanvasElement.prototype.getContext = () => null

const setup = () => render(<MemoryRouter><Landing /></MemoryRouter>)

describe('Landing page', () => {
  it('invites visitors to sign up or sign in', () => {
    auth.user = null
    setup()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/plain English/i)
    expect(screen.getAllByRole('link', { name: /create free account|get started/i }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0)
  })

  it('sends signed-in users to the dashboard instead', () => {
    auth.user = { full_name: 'Demo' }
    setup()
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
    for (const link of screen.getAllByRole('link', { name: /open dashboard/i })) expect(link).toHaveAttribute('href', '/dashboard')
  })

  it('explains the product sections', () => {
    auth.user = null
    setup()
    for (const id of ['product', 'features', 'how', 'security']) expect(document.getElementById(id)).not.toBeNull()
  })

  it('switches product screens by click and arrow keys', () => {
    auth.user = null
    setup()
    const tab = (name: string) => screen.getByRole('tab', { name })
    expect(tab('Dashboard')).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(tab('CRM'))
    expect(screen.getAllByAltText(/The CRM screen/).map((i) => i.getAttribute('src'))).toEqual(['/landing/leads-dark.webp', '/landing/leads-light.webp'])
    fireEvent.keyDown(tab('CRM'), { key: 'ArrowRight' })
    expect(tab('Approvals')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(tab('Approvals'), { key: 'ArrowRight' })
    expect(tab('Dashboard')).toHaveFocus()
  })

  it('has a button that pauses all motion, and cleans up when leaving', () => {
    auth.user = null
    const { unmount } = setup()
    const button = screen.getByRole('button', { name: 'Pause motion' })
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.dataset.motion).toBe('paused')
    unmount()
    expect(document.documentElement.dataset.motion).toBeUndefined()
  })
})
