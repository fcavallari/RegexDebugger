import { describe, expect, it, vi } from 'vitest'
import { answer } from '../regexClient'
import * as matcher from '../matcher'

describe('answer', () => {
  it('reports one hit per group label', () => {
    const r = answer({ pattern: '(a)(b)?', flags: 'g', input: 'xa', groupLabels: ['Group 1', 'Group 2'] })
    expect(r).toMatchObject({
      type: 'done',
      error: '',
      matches: [{ index: 1, text: 'a', groups: [{ value: 'a', offset: 1 }, { value: null, offset: -1 }] }],
    })
  })

  it('returns an error thrown while matching instead of losing the run', () => {
    const spy = vi.spyOn(matcher, 'runRegex').mockImplementation(() => {
      throw new RangeError('Maximum call stack size exceeded')
    })
    expect(answer({ pattern: 'a', flags: 'g', input: 'a', groupLabels: [] })).toMatchObject({
      matches: [],
      error: 'Maximum call stack size exceeded',
    })
    spy.mockRestore()
  })
})
