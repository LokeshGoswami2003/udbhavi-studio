import { preferences } from './storage.ts'
import { shortcutKey } from './validation.ts'
import { useState, useRef, useEffect } from 'react'
import { GripVertical, FileJson2, WrapText } from 'lucide-react'
import { changedLines, wordChanges, type TextPart } from './comparison.ts'
import {
  schema,
  labels,
  lists,
  sectionKeys,
  sectionName,
  pageStartLabel,
  recoveryFields,
  recoverField,
  type RecoveryField,
  type Message,
  type Resume,
  type Entry,
} from '../shared/resume.ts'

export function Splitter() {
  const [width, setWidth] = useState(() => Number(preferences.getItem('studio:split')) || 0)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const parent = ref.current!.parentElement!
    if (width) parent.style.setProperty('--editor-width', width + 'px')
    else parent.style.removeProperty('--editor-width')
    preferences.setItem('studio:split', String(width))
  }, [width])
  const move = (x: number) => setWidth(Math.min(window.innerWidth - 390, Math.max(350, x)))
  return (
    <div
      ref={ref}
      role="separator"
      aria-label="Resize editor"
      aria-orientation="vertical"
      aria-valuenow={Math.round(((width || innerWidth * 0.38) * 100) / innerWidth)}
      className="splitter"
      title="Drag to resize · Double-click to reset"
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e.clientX)
      }}
      onPointerUp={(e) => e.currentTarget.releasePointerCapture(e.pointerId)}
      onDoubleClick={() => setWidth(0)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') setWidth(0)
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          move(e.currentTarget.getBoundingClientRect().left + (e.key === 'ArrowLeft' ? -20 : 20))
        }
      }}
    >
      <GripVertical />
    </div>
  )
}

export function Source({
  resume,
  change,
  invalid,
  save,
}: {
  resume: Resume
  change: (r: Resume) => void
  invalid: (bad: boolean) => void
  save: () => void
}) {
  const [source, setSource] = useState(() => JSON.stringify(resume, null, 2))
  const [wrap, setWrap] = useState(true)
  const [issue, report] = useState('')
  const heading = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="source">
      <div>
        <FileJson2 /> <span tabIndex={-1} ref={heading}>Advanced editor · JSON</span><span className="grow" />
        <span className="source-shortcut">{shortcutKey} + S to save</span>
        <button
          type="button"
          aria-label="Wrap lines"
          title="Wrap lines"
          aria-pressed={wrap}
          onClick={() => setWrap(!wrap)}
        >
          <WrapText />
        </button>
      </div>
      <textarea
        aria-label="Résumé data (JSON)"
        aria-invalid={!!issue}
        value={source}
        spellCheck={false}
        wrap={wrap ? 'soft' : 'off'}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault()
            if (!issue) save()
          }
        }}
        onChange={(e) => {
          const value = e.currentTarget.value
          setSource(value)
          try {
            const result = schema.safeParse(JSON.parse(value))
            if (!result.success) {
              const err = result.error.issues[0]
              throw new Error([err.path.join('.'), err.message].filter(Boolean).join(' · '))
            }
            change(result.data)
            invalid(false)
            report('')
          } catch (e) {
            invalid(true)
            report(e instanceof Error ? e.message : 'Invalid JSON')
          }
        }}
      />
      {issue ? (
        <div role="alert">{issue} · Showing last valid PDF</div>
      ) : (
        <small>Your PDF updates as you type. Choose Save changes to keep your edits.</small>
      )}
    </div>
  )
}

type ComparedField = { key: string; old?: string; value: string; compact?: boolean; context?: string }
function changes(m: Message): ComparedField[] {
  const c = m.change!
  if (c.field !== 'document') {
    const bullets = c.field === 'projectDetails' || c.field === 'details'
    const key =
      c.field === 'projectDetails' ? 'Project' : c.field === 'details' ? 'Experience' : labels[c.field]
    if (bullets || c.field === 'skills') return [lineChange(key, m.before ?? '', c.value, bullets)]
    return [{ key, old: m.before, value: c.value }]
  }
  const from: Resume = JSON.parse(m.before!)
  const to: Resume = JSON.parse(c.value)
  const result: ComparedField[] = []
  function add(key: string, old: string = '', value: string = '') {
    if (value !== old) result.push({ key, old, value })
  }
  for (const key of [
    'name',
    'role',
    'contact',
    'summary',
    'skills',
    'credentials',
    'template',
    'typeface',
    'paperSize',
    'bodySize',
    'margins',
    'headings',
    'icons',
    'emphasis',
    'linkStyle',
    'linkColor',
    'lineSpacing',
    'sectionGap',
    'alignment',
    'accent',
    'lead',
  ] as const) {
    if ((key === 'skills' || key === 'credentials') && (from[key] ?? '') !== (to[key] ?? '')) {
      result.push(lineChange(labels[key], from[key] ?? '', to[key] ?? '', false))
    } else add(labels[key], from[key], to[key])
  }
  if (from.structure || to.structure) {
    add('Page header', from.structure?.header ?? from.template, to.structure?.header ?? to.template)
    add('Section labels', from.structure?.sections ?? from.template, to.structure?.sections ?? to.template)
    add('Entry layout', from.structure?.entries ?? from.template, to.structure?.entries ?? to.template)
  }
  add('Section order', from.order?.join(', '), to.order?.join(', '))
  const breaks = (r: Resume) =>
    r.pageBreaks
      ?.map((start, i) => 'Page ' + (i + 2) + ' begins with ' + pageStartLabel(r, start))
      .join('\n') ?? 'Automatic'
  if (from.pageBreaks?.join() !== to.pageBreaks?.join()) add('Page breaks', breaks(from), breaks(to))
  add('Spacing', from.compact ? 'Compact' : 'Auto', to.compact ? 'Compact' : 'Auto')
  const links = (r: Resume) => r.credentialLinks?.map((link) => link.text + ' · ' + link.url).join('\n')
  add('Certificate links', links(from), links(to))
  add('Early career', from.earlyCareer ? 'Yes' : 'No', to.earlyCareer ? 'Yes' : 'No')
  for (const key of sectionKeys)
    add('Heading · ' + sectionName(from, key), from.titles?.[key], to.titles?.[key])
  for (const key of lists) {
    const earlier = from[key] ?? []
    const later = to[key] ?? []
    const caption = (e?: Entry) =>
      [e?.title, e?.subtitle, e?.dates, e?.link, ...(e?.extraLinks ?? [])].filter(Boolean).join(' · ')
    // Match unchanged rows first so adding the newest job at the top does not
    // present every older job as rewritten. Avoid guessing across duplicate titles.
    const unmatched = new Set(earlier.keys())
    const matches = later.map((row) => {
      const exact = [...unmatched].find(
        (i) => caption(earlier[i]) === caption(row) && earlier[i].details === row.details,
      )
      if (exact !== undefined) unmatched.delete(exact)
      return exact
    })
    for (const [i, row] of later.entries()) {
      if (matches[i] !== undefined) continue
      const candidates = [...unmatched].filter(
        (j) => earlier[j].title === row.title && earlier[j].subtitle === row.subtitle,
      )
      const index =
        candidates.length === 1
          ? candidates[0]
          : earlier.length === later.length && unmatched.has(i)
            ? i
            : undefined
      if (index !== undefined) {
        matches[i] = index
        unmatched.delete(index)
      }
    }
    const positions = matches.filter((i): i is number => i !== undefined)
    if (positions.some((n, i) => i && n < positions[i - 1])) {
      const ordered = (rows: Entry[]) => rows.map((row) => caption(row)).join('\n')
      add(sectionName(to, key) + ' order', ordered(earlier), ordered(later))
    }
    const pairs = [
      ...later.map((next, i) => ({ prev: earlier[matches[i] ?? -1], next, i })),
      ...[...unmatched].map((i) => ({ prev: earlier[i], next: undefined, i })),
    ]
    for (const { prev, next, i } of pairs) {
      const heading = sectionName(to, key) + ' ' + (i + 1)
      if (!prev || !next) {
        const entry = (e?: Entry) => e && [caption(e), e.details].filter(Boolean).join('\n')
        add(heading, entry(prev), entry(next))
        continue
      }
      add(heading, caption(prev), caption(next))
      if (prev.details !== next.details)
        result.push(lineChange(next.title || prev.title || heading, prev.details, next.details, true))
    }
  }
  return result
}

function lineChange(key: string, before: string, after: string, bullets: boolean) {
  const { old, value, first, count, compact } = changedLines(before, after)
  const label = bullets ? 'Bullet' : 'Line'
  const context = count === 1 ? label + ' ' + first : label + 's ' + first + '–' + (first + count - 1)
  return { key, old, value, compact, context }
}

function highlight(parts: TextPart[] | undefined, deleted = false) {
  return parts?.map((part, i) =>
    !part.changed ? (
      part.text
    ) : deleted ? (
      <del key={i}>{part.text}</del>
    ) : (
      <ins key={i}>{part.text}</ins>
    ),
  )
}

export function ChangeList({
  message,
  compare,
  version,
}: {
  message: Message
  compare: boolean
  version?: number
}) {
  const list = changes(message)
  if (!list.length && version) return <p>The contents and formatting match your current résumé.</p>
  return (
    <div className="patch" tabIndex={list.length > 1 ? 0 : undefined}>
      {list.map((item, i) => {
        const { key, old, value } = item
        const diff = compare && old && value ? wordChanges(old, value) : undefined
        const showLabel = message.change?.field === 'document' && (!message.coach || list.length > 1)
        const label = [showLabel && key, item.compact && item.context].filter(Boolean).join(' · ')
        return (
          <div key={i}>
            {label && <b>{label}</b>}
            {(compare || !value) && (
              <div className="old">
                <span className="diff-label">{version ? 'Current' : 'Original'}</span>
                {highlight(diff?.old, true) ?? (old || (item.compact ? 'New line' : 'Previously empty'))}
              </div>
            )}
            <div className="rewrite">
              {(compare || !value) && (
                <span className="diff-label">
                  {version
                    ? 'Version ' + version
                    : message.status === 'applied'
                      ? 'Saved'
                      : 'Revised'}
                </span>
              )}
              {highlight(diff?.value) ?? (value || 'Removed')}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function VersionComparison({
  current,
  saved,
  version,
  back,
  restore,
  busy,
}: {
  current: Resume
  saved: Resume
  version: number
  busy: boolean
  back: () => void
  restore: (field?: RecoveryField) => void
}) {
  const [field, setField] = useState<RecoveryField>()
  const candidate = field ? recoverField(current, saved, field) : saved
  const message: Message = {
    from: 'studio',
    text: '',
    before: JSON.stringify(current),
    change: { field: 'document', value: JSON.stringify(candidate) },
  }
  const different = changes(message).length > 0
  const valid = schema.safeParse(candidate).success
  return (
    <section className="version-compare">
      <button className="quiet" onClick={back} disabled={busy}>
        ← All versions
      </button>
      <h3>Compare with version {version}</h3>
      <label>
        What to restore
        <select
          value={field ?? ''}
          disabled={busy}
          onChange={(e) => setField(recoveryFields.find((key) => key === e.target.value))}
        >
          <option value="">Entire résumé</option>
          {recoveryFields
            .filter(
              (key) =>
                JSON.stringify(current[key]) !== JSON.stringify(saved[key]) ||
                (key === 'credentials' &&
                  JSON.stringify(current.credentialLinks) !== JSON.stringify(saved.credentialLinks)),
            )
            .map((key) => (
              <option key={key} value={key}>
                {labels[key]}
              </option>
            ))}
        </select>
      </label>
      <ChangeList message={message} compare version={version} />
      {different && (
        <>
          <p>
            {valid
              ? (field ? 'All other sections and formatting stay as they are. ' : '') +
                'Restoring creates a new version.'
              : 'This change would make your résumé too long. Shorten another section first.'}
          </p>
          <button className="primary" disabled={busy || !valid} onClick={() => restore(field)}>
            {field ? 'Restore ' + labels[field].toLowerCase() : 'Restore version ' + version}
          </button>
        </>
      )}
    </section>
  )
}
