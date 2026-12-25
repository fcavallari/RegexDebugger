import { useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Frame } from '../Frame'
import { InputPane } from '../InputPane'
import type { Span } from '../Highlighter'
import { YaraPatternPane } from './YaraPatternPane'
import { YaraMatchList } from './YaraMatchList'
import { YaraAnalysis } from './YaraAnalysis'
import { analysisBadge, analyzePattern, costOf } from '../../lib/yarax/analyze'
import { useYaraScan } from './useYaraScan'
import { formatDiag, type YaraMatch, type YaraOptions } from '../../lib/yarax/engine'
import { matchBadge } from '../../lib/matcher'
import { matchSpans } from '../../lib/matchSpans'
import { mapBytes } from '../../lib/yarax/bytes'
import { YARA_SAMPLE_INPUT } from '../../lib/yarax/samples'
import type { Layout } from '../../lib/layout'
import type { Span as SourceSpan } from '../../lib/yarax/parse'

const NO_MATCHES: YaraMatch[] = []
const NO_SPANS: SourceSpan[] = []

export function YaraWorkbench({
  pattern,
  opts,
  input,
  onPattern,
  onOpts,
  onInput,
  layout,
  onLayout,
  sidebar,
}: {
  pattern: string
  opts: YaraOptions
  input: string
  onPattern: (v: string) => void
  onOpts: (o: YaraOptions) => void
  onInput: (v: string) => void
  layout: Layout
  onLayout: Dispatch<SetStateAction<Layout>>
  sidebar: ReactNode
}) {
  const [tab, setTab] = useState<'matches' | 'analysis'>('matches')
  const scan = useYaraScan(pattern, opts, input)
  const map = useMemo(() => mapBytes(input), [input])
  const result = scan.status === 'ready' ? scan.result : null
  // Diagnostics for an earlier pattern must not grade the current one.
  const fresh = scan.status === 'ready' && scan.fresh
  const errors = result?.errors ?? []
  const rejected = fresh && errors.length > 0
  // A stopped scan still compiled, so its warnings hold.
  const stoppedWarnings = scan.status === 'stopped' ? scan.warnings : null
  const warnings = result?.warnings ?? stoppedWarnings ?? []
  const matches = result?.matches ?? NO_MATCHES
  const analysis = useMemo(() => analyzePattern(pattern, opts), [pattern, opts])
  const diags = useMemo(
    () => (result && fresh ? [...result.errors, ...result.warnings] : stoppedWarnings),
    [result, fresh, stoppedWarnings],
  )
  const cost = useMemo(() => costOf(analysis, diags, opts.wide), [analysis, diags, opts.wide])
  const atomSpans = useMemo(
    () =>
      analysis.kind === 'ok' && !rejected
        ? analysis.atoms.pieces.flatMap((p) => (p.span ? [p.span] : []))
        : NO_SPANS,
    [analysis, rejected],
  )

  const inputSpans: Span[] = useMemo(
    () =>
      matchSpans(
        matches
          .map((m) => ({ start: map.charStart(m.offset), end: map.charEnd(m.offset + m.length) }))
          // Yara-X has no empty matches: this one lies past the end of a just shortened text.
          .filter((m) => m.start < m.end),
      ),
    [matches, map],
  )

  const badge =
    scan.status === 'loading' || scan.status === 'scanning'
      ? '…'
      : scan.status !== 'ready' || errors.length
        ? '!'
        : matchBadge(matches.length, scan.ms)

  return (
    <Frame
      layout={layout}
      onLayout={onLayout}
      sidebar={sidebar}
      left={
        <YaraPatternPane
          pattern={pattern}
          opts={opts}
          errors={errors}
          warnings={warnings}
          tokens={analysis.kind === 'ok' ? analysis.tokens : []}
          atomSpans={atomSpans}
          onPattern={onPattern}
          onOpts={onOpts}
        />
      }
      right={<InputPane input={input} spans={inputSpans} onInput={onInput} sample={YARA_SAMPLE_INPUT} />}
      results={
        <section className="results">
          <div className="tabs">
            <button className={'tab' + (tab === 'matches' ? ' tab-on' : '')} onClick={() => setTab('matches')}>
              Matches
              <span className="tab-badge">{badge}</span>
            </button>
            <button className={'tab' + (tab === 'analysis' ? ' tab-on' : '')} onClick={() => setTab('analysis')}>
              Analysis
              <span className={'tab-badge' + (cost && !rejected ? ` grade-${cost.grade}` : '')}>
                {analysisBadge(analysis, cost, rejected)}
              </span>
            </button>
          </div>
          <div className="results-body">
            {tab === 'analysis' ? (
              <YaraAnalysis pattern={pattern} analysis={analysis} diags={diags} cost={cost} onPattern={onPattern} />
            ) : scan.status === 'loading' ? (
              <div className="empty">Loading the Yara-X engine…</div>
            ) : scan.status === 'unavailable' ? (
              <div className="empty error-empty">
                Yara-X engine unavailable: {scan.reason}{' '}
                <button className="linkbtn" onClick={scan.retry}>
                  Retry
                </button>
              </div>
            ) : scan.status === 'scanning' ? (
              <div className="empty">Scanning…</div>
            ) : scan.status === 'stopped' ? (
              <div className="empty error-empty">
                Scan stopped after {scan.limitMs / 1000} seconds. This pattern is too slow on this text: try a more
                specific pattern or a shorter text.
              </div>
            ) : errors.length ? (
              <div className="empty error-empty yerr">{errors.map(formatDiag).join('\n')}</div>
            ) : (
              <YaraMatchList
                matches={matches}
                bytes={map.bytes}
                wideHint={opts.wide && !opts.ascii}
              />
            )}
          </div>
        </section>
      }
    />
  )
}
