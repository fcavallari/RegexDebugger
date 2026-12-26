import { describe, expect, it } from 'vitest'
import { DEFAULT_YARA_OPTIONS } from '../yarax/engine'
import { loadWork, saveWork, type Work } from '../work'

const KEY = 'regexdebugger.work'
const DEFAULTS: Work = {
  flavor: 'javascript',
  pattern: 'p',
  flags: 'g',
  input: 'text',
  yPattern: 'yp',
  yOpts: DEFAULT_YARA_OPTIONS,
  yInput: 'ytext',
}

const store = (value: string | null = null, limit = Infinity) => {
  const data = new Map<string, string>()
  if (value !== null) data.set(KEY, value)
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > limit) throw new Error('quota')
      data.set(k, v)
    },
  }
}
const load = (saved: unknown) => loadWork(store(JSON.stringify(saved)), DEFAULTS)

describe('loadWork and saveWork', () => {
  it('round-trips everything, empty values and half an emoji included', () => {
    const work: Work = {
      flavor: 'yarax',
      pattern: '',
      flags: '',
      input: 'a\n😀\ud83d',
      yPattern: 'x\\/y',
      yOpts: { ...DEFAULT_YARA_OPTIONS, i: true, wide: true },
      yInput: '',
    }
    const s = store()
    saveWork(s, work)
    expect(loadWork(s, DEFAULTS)).toEqual(work)
  })

  it('uses the defaults when nothing readable is saved', () => {
    for (const s of [undefined, store(), store('{oops'), store('null'), store('7')]) {
      expect(loadWork(s, DEFAULTS)).toEqual(DEFAULTS)
    }
  })

  it('replaces only the values that are not valid', () => {
    expect(load({ flavor: 'pcre', pattern: 5, flags: 'gxgi', input: 'kept', yOpts: { i: true, wide: 'yes' } })).toEqual({
      ...DEFAULTS,
      flags: 'gi',
      input: 'kept',
      yOpts: { ...DEFAULT_YARA_OPTIONS, i: true },
    })
  })

  it('keeps the patterns when the texts are too big to store', () => {
    const s = store(null, 1000)
    saveWork(s, { ...DEFAULTS, pattern: 'old', input: 'old text' })
    saveWork(s, { ...DEFAULTS, pattern: 'new', input: 'x'.repeat(2000) })
    // The sample text, not the one saved with an earlier pattern.
    expect(loadWork(s, DEFAULTS)).toEqual({ ...DEFAULTS, pattern: 'new' })
  })

  it('ignores storage that refuses everything', () => {
    expect(() => saveWork(store(null, 0), DEFAULTS)).not.toThrow()
    expect(() => saveWork(undefined, DEFAULTS)).not.toThrow()
  })
})
