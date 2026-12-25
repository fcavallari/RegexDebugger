import { useState } from 'react'

// Drawing thousands of rows makes every keystroke slow.
const STEP = 500

// The first rows of a long list, and a way to draw more. A new list starts over.
export function useRows<T>(all: T[]): { rows: T[]; showMore: () => void } {
  const [grown, setGrown] = useState({ all, count: STEP })
  const count = grown.all === all ? grown.count : STEP
  return { rows: all.slice(0, count), showMore: () => setGrown({ all, count: count + STEP }) }
}
