import { describe, expect, it } from 'vitest'
import { edges, project, rotate, spherePoints } from './scene'

describe('3D scene maths', () => {
  it('spreads points on the unit sphere', () => {
    const points = spherePoints(40)
    expect(points).toHaveLength(40)
    for (const p of points) expect(Math.hypot(...p)).toBeCloseTo(1)
  })

  it('keeps lengths when rotating', () => {
    expect(Math.hypot(...rotate([0.3, -0.4, 0.5], 1.2, -0.7))).toBeCloseTo(Math.hypot(0.3, -0.4, 0.5))
  })

  it('draws nearer points larger', () => {
    expect(project([0, 0, 1], 100).k).toBeGreaterThan(project([0, 0, -1], 100).k)
  })

  it('links only points within reach', () => {
    expect(edges([[0, 0, 0], [0.1, 0, 0], [1, 0, 0]], 0.2)).toEqual([[0, 1]])
  })
})
