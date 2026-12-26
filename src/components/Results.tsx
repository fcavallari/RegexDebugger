import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface ResultTab<Id extends string> {
  id: Id
  label: string
  badge?: string
  badgeClass?: string
}

// The results pane: a row of tabs and the panel of the selected one, which
// `children` fills. Arrow keys, Home and End move between the tabs.
export function Results<Id extends string>({
  tabs,
  tab,
  onTab,
  children,
}: {
  tabs: ResultTab<Id>[]
  tab: Id
  onTab: (id: Id) => void
  children: ReactNode
}) {
  const base = useId()
  const buttons = useRef(new Map<Id, HTMLButtonElement>())
  const tabId = (id: Id) => `${base}-${id}`
  const panelId = `${base}-panel`

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const at = tabs.findIndex((t) => t.id === tab)
    const to = {
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      ArrowRight: (at + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onTab(tabs[to].id)
    buttons.current.get(tabs[to].id)?.focus()
  }

  return (
    <section className="results">
      <div className="tabs" role="tablist" aria-label="Results" onKeyDown={onKeyDown}>
        {tabs.map(({ id, label, badge, badgeClass }) => {
          const on = id === tab
          return (
            <button
              key={id}
              ref={(el) => {
                if (el) buttons.current.set(id, el)
                else buttons.current.delete(id)
              }}
              type="button"
              role="tab"
              id={tabId(id)}
              aria-selected={on}
              // Only the selected tab's panel exists.
              aria-controls={on ? panelId : undefined}
              tabIndex={on ? 0 : -1}
              className={'tab' + (on ? ' tab-on' : '')}
              onClick={() => onTab(id)}
            >
              {label}
              {badge !== undefined && (
                <>
                  {' '}
                  <span className={'tab-badge' + (badgeClass ? ` ${badgeClass}` : '')}>{badge}</span>
                </>
              )}
            </button>
          )
        })}
      </div>
      <div className="results-body" role="tabpanel" id={panelId} aria-labelledby={tabId(tab)} tabIndex={0}>
        {children}
      </div>
    </section>
  )
}
