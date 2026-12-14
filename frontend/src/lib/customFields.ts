import { useQuery } from '@tanstack/react-query'
import { customFieldsApi } from './api'
import type { CustomField, CustomValue } from './types'

/** The company's own lead fields, in their chosen order. An empty list while loading or if they can't be loaded. */
export function useCustomFields(): CustomField[] {
  const q = useQuery({ queryKey: ['custom-fields'], queryFn: () => customFieldsApi.list(), staleTime: 60_000 })
  return q.data ?? []
}

/** How a saved value reads on screen. */
export function showCustomValue(f: CustomField, v: CustomValue | undefined): string {
  if (v === undefined || v === null || v === '') return '—'
  if (f.field_type === 'checkbox') return v === true ? 'Yes' : 'No'
  if (f.field_type === 'number' && typeof v === 'number') return v.toLocaleString()
  return String(v)
}

/** "Flat, Villa\nPlot" -> ["Flat","Villa","Plot"]: choices may be separated by commas or new lines. */
export function parseOptions(text: string): string[] {
  const seen: string[] = []
  for (const part of text.split(/[\n,]/)) {
    const o = part.trim()
    if (o && !seen.some((x) => x.toLowerCase() === o.toLowerCase())) seen.push(o)
  }
  return seen
}