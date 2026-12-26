import { useEffect, useState } from 'react'
import { browserStorage } from '../lib/layout'
import { saveWork, type Work } from '../lib/work'

const DELAY_MS = 300

// Saves the work shortly after each edit, or right away when the page is left.
// `work` must keep its identity between renders until something changes.
export function useSaveWork(work: Work): void {
  const [loaded] = useState(work)

  useEffect(() => {
    if (work === loaded) return
    // Once saved, stop listening: leaving later must not overwrite what
    // another tab saved since.
    const save = () => {
      stop()
      saveWork(browserStorage(), work)
    }
    const timer = setTimeout(save, DELAY_MS)
    const stop = () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', save)
    }
    window.addEventListener('pagehide', save)
    return stop
  }, [work, loaded])
}
