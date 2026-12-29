/** The maths behind the 3D hero: points on a sphere, two rotations and a perspective projection. */
export type Vec = [number, number, number]

/** `n` points spread evenly over a unit sphere (a Fibonacci spiral). */
export function spherePoints(n: number): Vec[] {
  const golden = Math.PI * (3 - Math.sqrt(5))
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - (i / (n - 1)) * 2
    const r = Math.sqrt(1 - y * y)
    return [Math.cos(golden * i) * r, y, Math.sin(golden * i) * r]
  })
}

/** Pairs of points closer than `reach`, used as the network's edges. */
export function edges(points: Vec[], reach: number): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++)
      if (Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1], points[i][2] - points[j][2]) < reach) out.push([i, j])
  return out
}

/** Spins around the vertical axis, then tips around the horizontal one. */
export function rotate([x, y, z]: Vec, yaw: number, pitch: number): Vec {
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw)
  const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw)
  return [x1, y * Math.cos(pitch) - z1 * Math.sin(pitch), y * Math.sin(pitch) + z1 * Math.cos(pitch)]
}

/** Screen offset from the centre, plus `k`: larger means nearer to the viewer. */
export function project([x, y, z]: Vec, radius: number, camera = 3.2) {
  const k = camera / (camera - z)
  return { x: x * radius * k, y: y * radius * k, k }
}
