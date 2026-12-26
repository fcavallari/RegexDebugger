// The patterns, options and texts of both flavors, kept across reloads.

import type { YaraOptions } from './yarax/engine'

export type Flavor = 'javascript' | 'yarax'

export interface Work {
  flavor: Flavor
  pattern: string
  flags: string
  input: string
  yPattern: string
  yOpts: YaraOptions
  yInput: string
}

const KEY = 'regexdebugger.work'

export function loadWork(storage: Pick<Storage, 'getItem'> | undefined, defaults: Work): Work {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(KEY) ?? 'null')
    const saved = (raw ?? {}) as Record<string, unknown>
    const text = (key: 'pattern' | 'flags' | 'input' | 'yPattern' | 'yInput') => {
      const v = saved[key]
      return typeof v === 'string' ? v : defaults[key]
    }
    const opts = (saved.yOpts ?? {}) as Record<string, unknown>
    const opt = (key: keyof YaraOptions) => {
      const v = opts[key]
      return typeof v === 'boolean' ? v : defaults.yOpts[key]
    }
    return {
      flavor: saved.flavor === 'javascript' || saved.flavor === 'yarax' ? saved.flavor : defaults.flavor,
      pattern: text('pattern'),
      flags: [...new Set(text('flags').replace(/[^gimsu]/g, ''))].join(''),
      input: text('input'),
      yPattern: text('yPattern'),
      yOpts: {
        i: opt('i'),
        s: opt('s'),
        nocase: opt('nocase'),
        wide: opt('wide'),
        ascii: opt('ascii'),
        fullword: opt('fullword'),
      },
      yInput: text('yInput'),
    }
  } catch {
    return defaults
  }
}

export function saveWork(storage: Pick<Storage, 'setItem'> | undefined, work: Work): void {
  const { input: _input, yInput: _yInput, ...rest } = work
  // Browsers cap what a site can store. If the texts don't fit, keep the rest,
  // so a reload doesn't pair an old text with a new pattern.
  for (const value of [work, rest]) {
    try {
      storage?.setItem(KEY, JSON.stringify(value))
      return
    } catch {
      // too big, or storage is blocked and nothing is remembered
    }
  }
}
