// @vitest-environment jsdom
// How App, Frame and the Yara-X components are wired together. Only the worker
// is fake: the clients, the hooks and the regex matcher are the real ones.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { syntaxError } from '../lib/matcher'
import { answer, type RegexRequest } from '../lib/regexClient'
import type { ScanRequest, WorkerReply } from '../lib/yarax/client'
import type { Diag, EngineResult } from '../lib/yarax/engine'

// What the Yara-X engine answers for each pattern. It never finishes a pattern
// that has no result here.
let yara: Record<string, { warnings?: Diag[]; result?: EngineResult }> = {}

class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror = null
  private isYara: boolean

  constructor(url: URL) {
    this.isYara = String(url).includes('engine.worker')
    this.reply({ type: 'ready' })
  }

  postMessage(request: RegexRequest | ScanRequest) {
    if (!this.isYara) return this.reply(answer(request as RegexRequest))
    const { warnings = [], result } = yara[request.pattern] ?? {}
    this.reply({ type: 'compiled', warnings } satisfies WorkerReply)
    if (result) this.reply({ type: 'done', result, ms: 1 } satisfies WorkerReply)
  }

  terminate() {}

  private reply(data: unknown) {
    void Promise.resolve().then(() => this.onmessage?.({ data }))
  }
}

beforeEach(() => {
  yara = {}
  vi.useFakeTimers()
  vi.stubGlobal('Worker', FakeWorker)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
// Longer than the pause before a scan, shorter than any time limit.
const settle = () => wait(200)

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const texts = (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.textContent)
const panel = () => screen.getByRole('tabpanel')

const diag = (severity: Diag['severity'], code: string, title: string): Diag => ({
  severity,
  code,
  title,
  labels: [],
  notes: [],
})
const SLOW = diag('warning', 'slow_pattern', 'slow pattern')

describe('JavaScript flavor', () => {
  const open = async (pattern: string, input: string) => {
    render(<App />)
    type('Regular expression pattern', pattern)
    type('Test string', input)
    await settle()
  }

  it('highlights the matches and their groups, and gives each group a column', async () => {
    await open('(?<key>\\w+)=(\\d+)', 'a=1, bc=23')
    expect(texts('.hl-match')).toEqual(['=', '='])
    expect(texts('.hl-g0')).toEqual(['a', 'bc'])
    expect(texts('.hl-g1')).toEqual(['1', '23'])
    expect(texts('th')).toEqual(['Match', 'key', 'Group 2'])
    expect(texts('td .mtext')).toEqual(['a=1', 'bc=23'])
    expect(texts('td .gvalue')).toEqual(['a', '1', 'bc', '23'])
  })

  it('shows the syntax error of an invalid pattern at the pattern and in the results', async () => {
    await open('(a', 'a')
    const error = syntaxError('(a', 'g')
    expect(error).not.toBe('')
    expect(texts('.errorbox')).toEqual([error])
    expect(panel().textContent).toBe(error)
  })

  it('matches again when a flag is switched on or off', async () => {
    await open('a', 'aAa')
    expect(texts('td .mtext')).toEqual(['a', 'a'])
    fireEvent.click(screen.getByRole('checkbox', { name: /ignore case/ }))
    await settle()
    expect(texts('td .mtext')).toEqual(['a', 'A', 'a'])
    fireEvent.click(screen.getByRole('checkbox', { name: /global/ }))
    await settle()
    expect(texts('td .mtext')).toEqual(['a'])
  })
})

describe('Yara-X flavor', () => {
  const open = async (pattern: string, input: string) => {
    render(<App />)
    fireEvent.change(screen.getByLabelText('Flavor'), { target: { value: 'yarax' } })
    type('Yara-X regular expression', pattern)
    type('Test string', input)
    await settle()
  }
  const grade = () => screen.getByRole('tab', { name: /^Analysis/ }).querySelector('.tab-badge')?.textContent

  it('highlights the matches and shows their text, which the engine gives as byte offsets', async () => {
    // é takes 2 bytes and € takes 3, so bytes and characters drift apart.
    yara['key.'] = {
      result: { matches: [{ offset: 3, length: 4 }, { offset: 8, length: 6 }], errors: [], warnings: [] },
    }
    await open('key.', 'é key1 key€ end')
    expect(texts('.hl-match')).toEqual(['key1', 'key€'])
    expect(texts('td .mtext')).toEqual(['key1', 'key€'])
  })

  it('says when a scan was stopped, and keeps its warnings', async () => {
    yara['toolong'] = { warnings: [SLOW] }
    await open('toolong', 'text')
    expect(panel().textContent).not.toContain('Scan stopped')
    await wait(2000)
    expect(panel().textContent).toContain('Scan stopped after 2 seconds')
    expect(texts('.warnbox')).toEqual(['slow_pattern: slow pattern'])
    expect(grade()).toBe('Slow')
  })

  it("doesn't grade a new pattern by the diagnostics of the previous one", async () => {
    yara['firstpattern'] = { result: { matches: [], errors: [], warnings: [SLOW] } }
    yara['secondpattern'] = { result: { matches: [], errors: [diag('error', 'E014', 'rejected')], warnings: [] } }
    await open('firstpattern', 'text')
    expect(grade()).toBe('Slow')

    // Before the engine has answered, only the pattern itself counts.
    type('Yara-X regular expression', 'secondpattern')
    expect(grade()).toBe('Fast')
    await settle()
    expect(grade()).toBe('!')

    type('Yara-X regular expression', 'thirdpattern')
    expect(grade()).toBe('Fast')
  })
})

describe('Frame', () => {
  it('widens the sidebar as its splitter is dragged left, and resets it on double-click', () => {
    // jsdom has no layout, and without a width every drag ends at the minimum.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1400, 900))
    render(<App />)
    const splitter = screen.getByRole('separator', { name: 'Resize the token reference' })
    const app = document.querySelector<HTMLElement>('.app')
    const sizes = () => ['--split', '--main-h', '--side-w'].map((name) => app?.style.getPropertyValue(name))
    const drag = (from: number, ...to: number[]) => {
      fireEvent.pointerDown(splitter, { clientX: from, pointerId: 1 })
      for (const x of to) fireEvent.pointerMove(splitter, { clientX: x, pointerId: 1 })
      fireEvent.pointerUp(splitter, { pointerId: 1 })
    }
    expect(sizes()).toEqual(['0.5', '280px', '340px'])

    drag(1000, 980, 950)
    expect(sizes()).toEqual(['0.5', '280px', '390px'])
    // The next drag goes on from there.
    drag(950, 970)
    expect(sizes()).toEqual(['0.5', '280px', '370px'])

    fireEvent.doubleClick(splitter)
    expect(sizes()).toEqual(['0.5', '280px', '340px'])
  })
})
