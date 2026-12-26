import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { PatternPane } from './components/PatternPane'
import { InputPane, SAMPLE_INPUT } from './components/InputPane'
import { MatchList } from './components/MatchList'
import { ExplanationPane } from './components/ExplanationPane'
import { TokenReference } from './components/TokenReference'
import { YaraWorkbench } from './components/yarax/YaraWorkbench'
import { Frame } from './components/Frame'
import { useRegexRun } from './components/useRegexRun'
import { useSaveWork } from './components/useSaveWork'
import {
  MAX_NESTING,
  extractGroupLabels,
  flattenTokens,
  nestingDepth,
  tokenize,
  type Token,
} from './lib/explain'
import { matchBadge, syntaxError } from './lib/matcher'
import type { MatchInfo } from './lib/matcher'
import { matchSpans } from './lib/matchSpans'
import { MATCH_LIMIT_MS } from './lib/regexClient'
import type { Span } from './components/Highlighter'
import { DEFAULT_YARA_OPTIONS } from './lib/yarax/engine'
import { YARA_DEFAULT_PATTERN, YARA_SAMPLE_INPUT } from './lib/yarax/samples'
import { browserStorage, loadLayout, saveLayout } from './lib/layout'
import { loadWork, type Flavor, type Work } from './lib/work'

const NO_MATCHES: MatchInfo[] = []

const DEFAULT_WORK: Work = {
  flavor: 'javascript',
  pattern: '([A-Z]+)\\s+(/\\S+)\\s+HTTP/(\\d\\.\\d)',
  flags: 'g',
  input: SAMPLE_INPUT,
  yPattern: YARA_DEFAULT_PATTERN,
  yOpts: DEFAULT_YARA_OPTIONS,
  yInput: YARA_SAMPLE_INPUT,
}

const TOKEN_CLASS: Record<Token['type'], string> = {
  literal: 'tok-lit',
  anchor: 'tok-anchor',
  dot: 'tok-dot',
  'meta-class': 'tok-meta',
  'escape-seq': 'tok-esc',
  backref: 'tok-back',
  'char-class': 'tok-class',
  alt: 'tok-alt',
  quantifier: 'tok-quant',
  'group-start': 'tok-group',
  'group-named': 'tok-named',
  'group-non': 'tok-non',
  'group-lookahead': 'tok-look',
  'group-lookbehind': 'tok-look',
}

function buildInputSpans(matches: MatchInfo[]): Span[] {
  return matchSpans(
    matches.map((m) => ({
      start: m.index,
      end: m.index + m.text.length,
      groups: m.groups.map((g) =>
        g.value !== null && g.offset >= 0 ? { start: g.offset, end: g.offset + g.value.length } : null,
      ),
    })),
  )
}

export default function App() {
  const [saved] = useState(() => loadWork(browserStorage(), DEFAULT_WORK))
  const [pattern, setPattern] = useState(saved.pattern)
  const [flags, setFlags] = useState(saved.flags)
  const [input, setInput] = useState(saved.input)
  const [tab, setTab] = useState<'matches' | 'explain'>('matches')
  const [flavor, setFlavor] = useState(saved.flavor)
  const [yPattern, setYPattern] = useState(saved.yPattern)
  const [yOpts, setYOpts] = useState(saved.yOpts)
  const [yInput, setYInput] = useState(saved.yInput)
  const [layout, setLayout] = useState(() => loadLayout(browserStorage()))

  useSaveWork(
    useMemo(
      () => ({ flavor, pattern, flags, input, yPattern, yOpts, yInput }),
      [flavor, pattern, flags, input, yPattern, yOpts, yInput],
    ),
  )

  useEffect(() => saveLayout(browserStorage(), layout), [layout])

  const onFlag = (f: string, on: boolean) =>
    setFlags((prev) => (on ? [...new Set(prev + f)].join('') : prev.replace(f, '')))

  const tooDeep = useMemo(() => nestingDepth(pattern) > MAX_NESTING, [pattern])
  const tokens: Token[] = useMemo(() => (tooDeep ? [] : tokenize(pattern, flags)), [pattern, flags, tooDeep])
  const invalid = useMemo(() => syntaxError(pattern, flags), [pattern, flags])
  const request = useMemo(
    () => (pattern && !invalid ? { pattern, flags, input, groupLabels: extractGroupLabels(tokens) } : null),
    [pattern, flags, input, tokens, invalid],
  )
  const run = useRegexRun(request)
  const error = invalid || (run.status === 'done' ? run.error : '')
  const matches = run.status === 'done' ? run.matches : NO_MATCHES
  // Labels of the pattern the matches belong to, which may be the previous one.
  const groupLabels = (run.status === 'done' ? run.request.groupLabels : []).map((label, i) => ({ label, index: i + 1 }))
  const ms = run.status === 'done' ? run.ms : 0
  const badge =
    run.status === 'running'
      ? '…'
      : error || run.status === 'stopped' || run.status === 'unavailable'
        ? '!'
        : matchBadge(matches.length, ms)

  const patternSpans: Span[] = useMemo(() => {
    const spans: Span[] = flattenTokens(tokens).map(({ token }) => ({
      start: token.start,
      end: token.end,
      className: TOKEN_CLASS[token.type],
    }))
    return spans
  }, [tokens])

  const inputSpans: Span[] = useMemo(() => buildInputSpans(matches), [matches])

  return (
    <div
      className="app"
      style={
        {
          '--split': layout.split,
          '--main-h': `${layout.mainHeight}px`,
          '--side-w': `${layout.sideWidth}px`,
        } as CSSProperties
      }
    >
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">&lt;/&gt;</span>
          <span className="brand-name">Fio&apos;s Regex Debugger</span>
        </div>
        <label className="flavor">
          Flavor
          <select value={flavor} onChange={(e) => setFlavor(e.target.value as Flavor)}>
            <option value="javascript">JavaScript</option>
            <option value="yarax">Yara-X</option>
          </select>
        </label>
      </header>

      {flavor === 'yarax' ? (
        <YaraWorkbench
          pattern={yPattern}
          opts={yOpts}
          input={yInput}
          onPattern={setYPattern}
          onOpts={setYOpts}
          onInput={setYInput}
          layout={layout}
          onLayout={setLayout}
          sidebar={<TokenReference flavor="yarax" />}
        />
      ) : (
        <Frame
          layout={layout}
          onLayout={setLayout}
          sidebar={<TokenReference flavor="javascript" />}
          left={
            <PatternPane
              pattern={pattern}
              flags={flags}
              spans={patternSpans}
              error={error}
              note={
                tooDeep
                  ? `This pattern is nested more than ${MAX_NESTING} levels deep, so it isn't colored and its groups aren't listed.`
                  : ''
              }
              onPattern={setPattern}
              onFlag={onFlag}
            />
          }
          right={<InputPane input={input} spans={inputSpans} onInput={setInput} />}
          results={
            <section className="results">
              <div className="tabs">
                <button
                  className={'tab' + (tab === 'matches' ? ' tab-on' : '')}
                  onClick={() => setTab('matches')}
                >
                  Matches
                  <span className="tab-badge">{badge}</span>
                </button>
                <button
                  className={'tab' + (tab === 'explain' ? ' tab-on' : '')}
                  onClick={() => setTab('explain')}
                >
                  Explanation
                </button>
              </div>
              <div className="results-body">
                {tab === 'explain' && tooDeep ? (
                  <div className="empty">This pattern is too deeply nested to explain.</div>
                ) : tab === 'explain' ? (
                  <ExplanationPane tokens={tokens} flags={flags} />
                ) : error ? (
                  <div className="empty error-empty">{error}</div>
                ) : run.status === 'running' ? (
                  <div className="empty">Matching…</div>
                ) : run.status === 'stopped' ? (
                  <div className="empty error-empty">
                    Matching stopped after {MATCH_LIMIT_MS / 1000} seconds. This pattern is too slow on this text: try a
                    more specific pattern or a shorter text.
                  </div>
                ) : run.status === 'unavailable' ? (
                  <div className="empty error-empty">
                    The regex worker could not start: {run.reason}{' '}
                    <button className="linkbtn" onClick={run.retry}>
                      Retry
                    </button>
                  </div>
                ) : (
                  <MatchList matches={matches} groupLabels={groupLabels} />
                )}
              </div>
            </section>
          }
        />
      )}
    </div>
  )
}
