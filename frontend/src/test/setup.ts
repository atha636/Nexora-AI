import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())
// jsdom has no canvas; the 3D scene simply does not draw there
HTMLCanvasElement.prototype.getContext = () => null
