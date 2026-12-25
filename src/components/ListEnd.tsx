import { MAX_MATCHES } from '../lib/matcher'

const count = (n: number) => n.toLocaleString('en-US')

// What a match table leaves out: rows not drawn yet, and matches past the limit.
export function ListEnd({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  const limited = total >= MAX_MATCHES
  if (shown === total && !limited) return null
  return (
    <div className="empty">
      {shown < total && (
        <>
          Showing {count(shown)} of {count(total)} matches.{' '}
          <button className="linkbtn" onClick={onMore}>
            Show more
          </button>{' '}
        </>
      )}
      {limited && `Matching stops at ${count(MAX_MATCHES)} matches, so there may be more.`}
    </div>
  )
}
