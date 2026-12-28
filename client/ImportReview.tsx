import { importGaps, restoreGap } from '../shared/importReview.ts'
import type { Resume } from '../shared/resume.ts'
import { useState } from 'react'

export function ImportReview({
  local,
  current,
  update,
  inspect,
}: {
  local: Resume
  current: Resume
  update: (resume: Resume) => void
  inspect: (path: string) => void
}) {
  const [open, toggle] = useState(false)
  const gaps = importGaps(local, current)
  if (!gaps.length) return null
  return (
    <div className="import-checks">
      <button className="check-toggle" aria-expanded={open} onClick={() => toggle(!open)}>
        <b>{gaps.length === 1 ? '1 difference to check' : gaps.length + ' differences to check'}</b>
        <span>{open ? 'Hide' : 'Compare'}</span>
      </button>
      {open && (
        <div className="gap-list">
          <small>
            Compare your import with the new draft. Check whether the same details appear under a different heading.
          </small>
          {gaps.map((gap) => {
            const { section, index, field, original, label, reason } = gap
            const canRestore = current[section] && (field || current[section]!.length < 15)
            return (
              <article key={[section, index, field, label, original.title, original.dates].join('/')}>
                <small>{reason}</small>
                <b>{label}</b>
                <div>
                  <strong>Your import</strong>
                  <p>
                    {field
                      ? original[field]
                      : [original.title, original.subtitle, original.dates, original.details]
                          .filter(Boolean)
                          .join('\n')}
                  </p>
                </div>
                {field && (
                  <div>
                    <strong>Current draft</strong>
                    <p>{gap.current || 'Empty'}</p>
                  </div>
                )}
                <div className="gap-actions">
                  {canRestore && (
                    <button className="outline" onClick={() => update(restoreGap(current, gap))}>
                      {field ? 'Use original ' + field : 'Add this entry'}
                    </button>
                  )}
                  {current[section] && (
                    <button
                      className="quiet"
                      onClick={() => inspect(field ? [section, index, field].join('.') : section)}
                    >
                      Check draft
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
