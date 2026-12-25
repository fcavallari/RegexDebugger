// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRegexRun } from '../useRegexRun'
import type { RegexClient, RegexDone, RegexRequest } from '../../lib/regexClient'

const req = (pattern: string, input = 'a'): RegexRequest => ({ pattern, flags: 'g', input, groupLabels: [] })
const done = (text: string): RegexDone => ({
  type: 'done',
  matches: [{ index: 0, text, groups: [] }],
  error: '',
  ms: 1,
})

// Leaves every run open until the test finishes it.
function fakeClient() {
  const calls: { pattern: string; finish: (o: RegexDone | 'stopped' | 'replaced') => void; fail: (e: Error) => void }[] = []
  const client: RegexClient = {
    run: (request) =>
      new Promise((resolve, reject) => {
        calls.push({ pattern: request.pattern, finish: resolve, fail: reject })
      }),
  }
  return { client, calls }
}

const render = (client: RegexClient, first: RegexRequest | null = req('a')) =>
  renderHook(({ r }: { r: RegexRequest | null }) => useRegexRun(r, client), { initialProps: { r: first } })

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useRegexRun', () => {
  it('runs every edit at once and keeps the previous result until the new one arrives', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    expect(result.current.status).toBe('running')
    await act(async () => calls[0].finish(done('one')))
    expect(result.current).toMatchObject({ status: 'done', request: { pattern: 'a' }, matches: [{ text: 'one' }] })
    rerender({ r: req('ab') })
    expect(calls.map((c) => c.pattern)).toEqual(['a', 'ab'])
    // The result stays paired with the request it belongs to.
    expect(result.current).toMatchObject({ status: 'done', request: { pattern: 'a' }, matches: [{ text: 'one' }] })
    await act(async () => calls[1].finish(done('two')))
    expect(result.current).toMatchObject({ status: 'done', request: { pattern: 'ab' }, matches: [{ text: 'two' }] })
  })

  it('ignores a result that arrives after a newer edit', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    rerender({ r: req('ab') })
    await act(async () => calls[0].finish(done('one')))
    expect(result.current.status).toBe('running')
  })

  it('drops the old result when no new one arrives for a while, even while typing', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    await act(async () => calls[0].finish(done('one')))
    rerender({ r: req('a', 'ab') })
    act(() => vi.advanceTimersByTime(200))
    rerender({ r: req('a', 'abc') })
    act(() => vi.advanceTimersByTime(99))
    expect(result.current.status).toBe('done')
    act(() => vi.advanceTimersByTime(1))
    expect(result.current.status).toBe('running')
    await act(async () => calls[2].finish(done('three')))
    expect(result.current).toMatchObject({ status: 'done', matches: [{ text: 'three' }] })
    // The next edit gets the full wait again.
    rerender({ r: req('a', 'abcd') })
    expect(result.current.status).toBe('done')
  })

  it('reports a stopped run until anything is edited', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    await act(async () => calls[0].finish('stopped'))
    expect(result.current.status).toBe('stopped')
    rerender({ r: req('a', 'ab') })
    expect(result.current.status).toBe('running')
  })

  it('runs nothing without a request', () => {
    const { client, calls } = fakeClient()
    const { result } = render(client, null)
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current.status).toBe('idle')
    expect(calls).toHaveLength(0)
  })

  it('offers a retry after the worker fails to load', async () => {
    const { client, calls } = fakeClient()
    const { result } = render(client)
    await act(async () => calls[0].fail(new Error('offline')))
    const failed = result.current
    expect(failed).toMatchObject({ status: 'unavailable', reason: 'offline' })
    act(() => {
      if (failed.status === 'unavailable') failed.retry()
    })
    expect(calls).toHaveLength(2)
    await act(async () => calls[1].finish(done('one')))
    expect(result.current.status).toBe('done')
  })
})
