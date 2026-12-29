import { preferences } from './storage.ts'
import { ChangeList } from './Workbench.tsx'
import { pdfCheckTitle } from './PdfCheck.tsx'
import { recoverAttempt, rememberAttempt, type Attempt } from './recovery.ts'
import { fieldIssue } from './validation.ts'
import { ChatTools, CoachNote } from './Coach.tsx'
import { SelectedText, UserMessage } from './ChatExtras.tsx'
import { changedLine, textTargets } from './pdfText.ts'
import { auditResume } from '../shared/coachChips.ts'
import {
  chatFull,
  maxChatMessages,
  maxSelectionLength,
  splitSelection,
  chatStages,
  editCommand,
  editShortcut,
  fitRequest,
  priorityRequest,
  canPrioritize,
  readinessRequest,
  designRequest,
  reviewDecision,
  selectionMarker,
  summaryPreview,
  type ChatStage,
  type ChatControls,
} from '../shared/chat.ts'
import { activeCoaching, pendingCoachIndex } from '../shared/coaching.ts'
import { useEffect, useMemo, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import {
  Plus,
  Check,
  ChevronDown,
  Trash2,
  ArrowUp,
  Square,
  SlidersHorizontal,
  FileCheck2,
  Paperclip,
  AlignLeft,
  ScanLine,
  Minimize2,
  Pause,
  ClipboardList,
  BriefcaseBusiness,
  X,
  LoaderCircle,
  MessageCircleQuestion,
  PanelsTopLeft,
  Eye,
  EyeOff,
  ArrowDown,
  ChevronUp,
} from 'lucide-react'
import { demoEdit, unansweredRequest,
  customKeys,
  withCredentials,
  certificateLines,
  entryKeys,
  sectionOrder,
  sectionName,
  labels,
  schema,
  emptyEntry,
  type Resume,
  type Thread,
  type Message,
  type Entry,
} from '../shared/resume.ts'

function TurnProgress({ stage }: { stage: ChatStage }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((performance.now() - start) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])
  const detail =
    stage === 'checking'
      ? 'Comparing both layouts before choosing one.'
      : stage === 'arranging'
        ? 'Looking for a natural place to split the pages.'
        : stage === 'refining'
          ? 'Checking how the text fits in the new layout.'
          : stage === 'reviewing'
            ? 'Checking how the text fits on each page.'
            : 'You can type your next message while you wait.'
  return (
    <div className="turn-progress">
      <div className="byline">
        <Mark size={20} />
        <span role="status" aria-atomic="true">
          {chatStages[stage]}
        </span>
        {seconds >= 4 && (
          <span className="turn-time" aria-hidden="true">
            {seconds}s
          </span>
        )}
      </div>
      {seconds >= 6 && <p className="turn-detail">{detail}</p>}
    </div>
  )
}

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <path
          key={i}
          transform={'rotate(' + 45 * i + ' 16 16)'}
          d="M16 15C12 10 12 4 16 0C20 4 20 10 16 15Z"
        />
      ))}
    </svg>
  )
}
export function DiscardDialog({ keep, discard, next }: {
  keep: () => void
  discard: () => void
  next?: string
}) {
  return <Dialog title="Discard your changes?" close={keep}>
    <p>{next ?? 'You’ll lose the changes you made here.'}</p>
    <div className="row discard-actions">
      <button className="primary" onClick={keep}>Keep editing</button>
      <button className="danger" onClick={discard}>Discard changes</button>
    </div>
  </Dialog>
}

export function Dialog({
  title,
  focusSearch = false,
  close,
  children,
  wide = false,
  guardChanges = false,
  locked = false,
}: {
  title: string
  focusSearch?: boolean
  close: () => void
  children: ReactNode
  wide?: boolean
  guardChanges?: boolean
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const changed = useRef(false)
  const [confirming, confirmClose] = useState(false)
  function dismiss() {
    if (locked) return
    if (guardChanges && changed.current) confirmClose(true)
    else close()
  }
  useEffect(() => {
    const d = ref.current!
    const opener = document.activeElement
    d.showModal()
    return () => {
      d.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    changed.current = false
    dialog.scrollTop = 0
    const focus = focusSearch
      ? dialog.querySelector<HTMLInputElement>('input[type=search]')
      : dialog.querySelector('h2')
    focus?.focus({preventScroll:true})
  }, [title, focusSearch])
  return (
    <>
    <dialog
      ref={ref}
      aria-label={title}
      onChangeCapture={() => {
        if (guardChanges) changed.current = true
      }}
      onClickCapture={(e) => {
        if (
          guardChanges &&
          (e.target as Element).closest(
            '.swatches button,.sort-row button,.template-reset button,.fields button,.format-panel .quiet',
          )
        )
          changed.current = true
      }}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === ref.current) dismiss()
      }}
    >
      <div className="modal">
        <div className="modalTitle">
          <h2 tabIndex={-1}>{title}</h2>
          <button aria-label="Close" title="Close" className="icon" disabled={locked} onClick={dismiss}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
    {confirming && <DiscardDialog keep={() => confirmClose(false)} discard={() => { confirmClose(false); close() }} />}
    </>
  )
}

export function PasswordField({ signup, confirm = false }: { signup: boolean; confirm?: boolean }) {
  const id = useId()
  const [shown, reveal] = useState(false)
  return (
    <div className="password-field">
      <label htmlFor={id}>
        {confirm ? 'Confirm password' : signup ? 'Password · 12 characters minimum' : 'Password'}
      </label>
      <div>
        <input id={id} type={shown ? 'text' : 'password'} name={confirm ? 'confirmPassword' : 'password'}
          required minLength={12} maxLength={128} autoComplete={signup ? 'new-password' : 'current-password'} />
        <button type="button" className="icon"
          aria-label={(shown ? 'Hide' : 'Show') + (confirm ? ' confirmation' : '') + ' password'}
          aria-controls={id} onClick={() => reveal(!shown)}>
          {shown ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  )
}

export function ResumeFields({ value: r, onChange }: { value: Resume; onChange: (r: Resume) => void }) {
  const languageSection = customKeys.find(k => r[k] && /^(?:spoken )?languages?$/i.test(sectionName(r, k)))
  const languageKey = languageSection ?? customKeys.find(k => !r[k])
  const [advancedLanguages, setAdvancedLanguages] = useState(false)
  const simpleLanguages = languageKey && !advancedLanguages && (!languageSection ||
    (r[languageSection]!.length <= 1 && r[languageSection]!.every(e => !e.subtitle && !e.dates && !e.details && !e.link && !e.extraLinks?.length)))
  const prefix = useId()
  const validation = schema.safeParse(r)
  const issue = !validation.success ? fieldIssue(r, validation.error.issues[0]) : undefined
  const issueId = prefix + '-error'
  const identify = (path: string, hint?: string) => ({
    'data-field': path,
    'aria-invalid': path === issue?.path || undefined,
    'aria-describedby': path === issue?.path ? [hint, issueId].filter(Boolean).join(' ') : hint,
  })
  const explain = (path: string) =>
    issue?.path === path ? <small id={issueId} className="field-problem">{issue.reason}</small> : null
  function field(key: 'name' | 'role' | 'contact' | 'summary' | 'skills' | 'credentials') {
    const hint = key === 'skills' || key === 'contact' ? prefix + key : undefined
    const props = {
      'aria-label': labels[key],
      ...identify(key, hint),
      // Backups and imports may use pipes. The PDF and Word exporters already
      // accept line breaks, so the form can show one contact item per line.
      value: key === 'contact' ? r.contact.replace(/[ \t]*\|[ \t]*/g, '\n') : r[key] ?? '',
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        onChange(
          key === 'credentials' ? withCredentials(r, e.target.value) : { ...r, [key]: e.target.value },
        ),
    }
    return (
      <label key={key}>
        {labels[key]}
        {key === 'skills' && (
          <small id={hint}>Use one category per line, for example “Languages: Java, Python”.</small>
        )}
        {key === 'contact' && <small id={hint}>Add your email, phone or links, one per line.</small>}
        {key === 'name' || key === 'role' ? (
          <input maxLength={240} {...props} />
        ) : (
          <textarea
            rows={key === 'summary' ? 5 : key === 'contact' ? 4 : 3}
            maxLength={key === 'contact' ? 500 : key === 'summary' ? 2500 : 1800}
            {...props}
          />
        )}
        {explain(key)}
      </label>
    )
  }
  return (
    <div className="fields">
      <h3>Personal details</h3>
      {field('name')}
      {field('role')}
      {field('contact')}
      {field('summary')}
      {entryKeys(r).filter(key => !simpleLanguages || key !== languageKey).map((key) => {
        const entries = r[key]!

        function change(rows: Entry[]) {
          onChange({ ...r, [key]: rows })
        }
        return (
          <section key={key} data-field={key}>
            <h3>{sectionName(r, key)}</h3>
            {explain(key)}
            {key.startsWith('custom') && (
              <>
                <label>
                  Section heading
                  <input
                    maxLength={40}
                    {...identify('titles.' + key)}
                    aria-label="Section heading"
                    value={r.titles?.[key] ?? ''}
                    onChange={(e) => onChange({ ...r, titles: { ...r.titles, [key]: e.target.value } })}
                  />
                  {explain('titles.' + key)}
                </label>
                {!entries.length && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      const next = structuredClone(r)
                      delete next[key]
                      delete next.titles?.[key]
                      next.order = next.order?.filter((k) => k !== key)
                      onChange(next)
                    }}
                  >
                    Remove empty section
                  </button>
                )}
              </>
            )}
            {entries.map((entry, i) => (
              <details
                key={i}
                aria-label={sectionName(r, key) + ' ' + (i + 1) + ' · ' + (entry.title || 'New entry')}
                ref={(el) => {
                  if (el && !entry.title) el.open = true
                }}
              >
                <summary>{entry.title || 'New entry'}</summary>
                {(['title', 'subtitle', 'dates', 'details'] as const).map((k) => {
                  const label = {
                    title: 'Title',
                    subtitle: 'Organization and location',
                    dates: 'Dates',
                    details: 'Details · one bullet per line',
                  }[k]
                  const props = {
                    'aria-label': label,
                    value: entry[k],
                    ...identify(key + '.' + i + '.' + k),
                    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                      change(entries.map((row, j) => (i === j ? { ...row, [k]: e.target.value } : row))),
                  }
                  return (
                    <label key={k}>
                      {label}
                      {k === 'details' ? (
                        <textarea rows={6} maxLength={4000} {...props} />
                      ) : (
                        <input maxLength={240} {...props} />
                      )}
                      {explain(key + '.' + i + '.' + k)}
                    </label>
                  )
                })}
                <label>
                  Reference link
                  <input
                    aria-label="Reference link"
                    type="url"
                    placeholder="https://…"
                    maxLength={1200}
                    value={entry.link ?? ''}
                    {...identify(key + '.' + i + '.link')}
                    onChange={(e) =>
                      change(entries.map((row, j) => (i === j ? { ...row, link: e.target.value } : row)))
                    }
                  />
                  {explain(key + '.' + i + '.link')}
                </label>
                {(!!entry.link || !!entry.extraLinks?.length) && (
                  <label>
                    Additional links · up to five, one per line
                    <textarea
                      rows={Math.max(1, entry.extraLinks?.length ?? 0)}
                      value={entry.extraLinks?.join('\n') ?? ''}
                      {...identify(key + '.' + i + '.extraLinks')}
                      aria-label="Additional links · up to five, one per line"
                      onBlur={() => {
                        if (entry.extraLinks?.some((url) => !url.trim() || url !== url.trim()))
                          change(
                            entries.map((row, j) =>
                              j === i
                                ? {
                                    ...row,
                                    extraLinks: row.extraLinks?.map((url) => url.trim()).filter(Boolean),
                                  }
                                : row,
                            ),
                          )
                      }}
                      onChange={(e) =>
                        change(
                          entries.map((row, j) =>
                            i === j
                              ? { ...row, extraLinks: e.target.value ? e.target.value.split('\n') : [] }
                              : row,
                          ),
                        )
                      }
                    />
                    {explain(key + '.' + i + '.extraLinks')}
                  </label>
                )}
                <label>
                  Move entry to
                  <select
                    value={key}
                    onChange={(e) => {
                      const target = entryKeys(r).find((k) => k === e.target.value)
                      if (target && target !== key)
                        onChange({
                          ...r,
                          [key]: entries.filter((_, j) => j !== i),
                          [target]: [...r[target]!, entry],
                        })
                    }}
                  >
                    {entryKeys(r).map((k) => (
                      <option key={k} value={k} disabled={k !== key && r[k]!.length >= 15}>
                        {sectionName(r, k)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="row entry-buttons">
                  <button
                    type="button"
                    aria-label={'Move up · ' + sectionName(r, key) + ' ' + (i + 1)}
                    title="Move up"
                    disabled={i === 0}
                    onClick={() => {
                      const rows = [...entries]
                      rows.splice(i, 1)
                      rows.splice(i - 1, 0, entry)
                      change(rows)
                    }}
                  >
                    <ChevronUp />
                  </button>
                  <button
                    type="button"
                    aria-label={'Move down · ' + sectionName(r, key) + ' ' + (i + 1)}
                    title="Move down"
                    disabled={i + 1 === entries.length}
                    onClick={() => {
                      const rows = [...entries]
                      rows.splice(i, 1)
                      rows.splice(i + 1, 0, entry)
                      change(rows)
                    }}
                  >
                    <ArrowDown />
                  </button>
                  <span className="grow" />
                  <button
                    type="button"
                    className="danger"
                    aria-label={
                      'Remove entry · ' + sectionName(r, key) + ' ' + (i + 1) + ' · ' + entry.title
                    }
                    onClick={() => change(entries.filter((_, j) => i !== j))}
                  >
                    <Trash2 />
                    Remove entry
                  </button>
                </div>
              </details>
            ))}
            <button
              type="button"
              className="quiet"
              disabled={entries.length >= 15}
              aria-label={'Add entry · ' + sectionName(r, key)}
              onClick={() => change([...entries, emptyEntry()])}
            >
              <Plus />
              Add entry
            </button>
          </section>
        )
      })}
      {customKeys.some((k) => !r[k]) && (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            const key = customKeys.find((k) => !r[k])!
            onChange({ ...r, [key]: [], titles: { ...r.titles, [key]: 'New section' } })
          }}
        >
          <Plus />
          Add custom section
        </button>
      )}
      {field('skills')}
      {simpleLanguages && languageKey && <>
        <label>Spoken languages
          <input aria-label="Spoken languages" placeholder="Hindi, English" maxLength={240}
            {...identify(languageKey + '.0.title')} value={r[languageKey]?.[0]?.title ?? ''}
            onChange={e => {
              const value = e.target.value
              const next = structuredClone(r)
              if (!value) {
                delete next[languageKey]
                delete next.titles?.[languageKey]
                next.order = next.order?.filter(k => k !== languageKey)
              } else {
                next.titles = {...next.titles, [languageKey]: r.titles?.[languageKey] || 'Languages'}
                next[languageKey] = [{...emptyEntry(), title:value}]
              }
              onChange(next)
            }} />
          {explain(languageKey + '.0.title')}
        </label>
        {languageSection && <button type="button" className="quiet" onClick={() => setAdvancedLanguages(true)}>Edit languages as separate entries</button>}
      </>}
      {field('credentials')}
      {(!!r.credentials?.trim() || !!r.credentialLinks?.length) && (
        <details className="certificate-links">
          <summary>
            Certificate links
            {r.credentialLinks?.some((link) => !certificateLines(r.credentials).includes(link.text)) &&
              ' · Unassigned links won’t appear in the PDF'}
          </summary>
          {certificateLines(r.credentials).map((text) => (
            <label key={text}>
              {text}
              <input
                type="url"
                placeholder="https://…"
                maxLength={1200}
                disabled={
                  (r.credentialLinks?.length ?? 0) >= 20 &&
                  !r.credentialLinks?.some((l) => l.text === text)
                }
                value={r.credentialLinks?.find((l) => l.text === text)?.url ?? ''}
                {...identify('credentialLinks.' + r.credentialLinks?.findIndex(l => l.text === text))}
                aria-label={text}
                onChange={(e) => {
                  const links = r.credentialLinks?.filter((l) => l.text !== text) ?? []
                  if (e.target.value) links.push({ text, url: e.target.value })
                  onChange({ ...r, credentialLinks: links })
                }}
              />
              {explain('credentialLinks.' + r.credentialLinks?.findIndex(l => l.text === text))}
            </label>
          ))}
          {r.credentialLinks
            ?.filter((l) => !certificateLines(r.credentials).includes(l.text))
            .map((link, i) => (
              <label key={i}>
                Reassign link for {link.text}
                <small>{link.url}</small>
                <select
                  value=""
                  onChange={(e) => {
                    const links = r.credentialLinks?.filter((l) => l !== link) ?? []
                    const text = certificateLines(r.credentials)[Number(e.target.value)]
                    if (text) links.push({ text, url: link.url })
                    onChange({ ...r, credentialLinks: links })
                  }}
                >
                  <option value="" disabled>
                    Choose a certificate
                  </option>
                  {certificateLines(r.credentials).map((text, i) => (
                    <option
                      key={text}
                      value={i}
                      disabled={r.credentialLinks?.some((l) => l.text === text)}
                    >
                      {text}
                    </option>
                  ))}
                  <option value="-1">Remove this link</option>
                </select>
              </label>
            ))}
        </details>
      )}
    </div>
  )
}

function DesignSummary({ resume, before }: { resume: Resume; before?: string }) {
  let prev: Resume | undefined
  if (before) {
    try { prev = JSON.parse(before) as Resume } catch { prev = undefined }
  }
  const diffs: string[] = []
  if (prev && prev.name !== undefined) {
    const prevFirst = sectionOrder(prev).find(key => prev![key]?.length)
    const nextFirst = sectionOrder(resume).find(key => resume[key]?.length)
    if (prevFirst !== nextFirst && nextFirst) diffs.push(sectionName(resume, nextFirst) + ' first')
    else if (sectionOrder(prev).join(',') !== sectionOrder(resume).join(',')) diffs.push('Section order updated')
    if ((prev.accent ?? '') !== (resume.accent ?? '') && resume.accent) diffs.push(resume.accent + ' accent')
    if ((prev.headings ?? '') !== (resume.headings ?? '') && resume.headings && resume.headings !== 'Template')
      diffs.push(resume.headings.toLowerCase() + ' headings')
    if ((prev.typeface ?? '') !== (resume.typeface ?? '') && resume.typeface) diffs.push(resume.typeface + ' font')
    if ((prev.alignment ?? '') !== (resume.alignment ?? '') && resume.alignment && resume.alignment !== 'Template')
      diffs.push(resume.alignment.toLowerCase() + ' alignment')
    if ((prev.structure?.header ?? '') !== (resume.structure?.header ?? '') && resume.structure?.header)
      diffs.push(resume.structure.header.toLowerCase() + ' header')
    if ((prev.structure?.sections ?? '') !== (resume.structure?.sections ?? '') && resume.structure?.sections)
      diffs.push(resume.structure.sections === 'Side labels' ? 'side headings' : 'full-width sections')
    if ((prev.structure?.entries ?? '') !== (resume.structure?.entries ?? '') && resume.structure?.entries)
      diffs.push(resume.structure.entries === 'Inline' ? 'inline job details' : 'stacked job details')
    if (!!prev.compact !== !!resume.compact) diffs.push(resume.compact ? 'compact spacing' : 'standard spacing')
    if ((prev.lineSpacing ?? '') !== (resume.lineSpacing ?? '') && resume.lineSpacing) {
      const a = Number(prev.lineSpacing), b = Number(resume.lineSpacing)
      diffs.push(!Number.isNaN(a) && !Number.isNaN(b) ? (b > a ? 'more line spacing' : 'tighter line spacing') : 'adjusted line spacing')
    }
    if ((prev.sectionGap ?? '') !== (resume.sectionGap ?? '') && resume.sectionGap) {
      const a = Number(prev.sectionGap), b = Number(resume.sectionGap)
      diffs.push(!Number.isNaN(a) && !Number.isNaN(b) ? (b > a ? 'more section space' : 'tighter section space') : 'adjusted section spacing')
    }
    if (!diffs.length && prev.template !== resume.template) diffs.push(resume.template + ' template')
  }
  const first = sectionOrder(resume).find(key => resume[key]?.length)
  const fallback = [
    first && sectionName(resume, first) + ' first',
    resume.structure?.sections === 'Side labels' ? 'side headings' : 'full-width sections',
    resume.structure?.entries === 'Inline' ? 'inline job details' : 'stacked job details',
  ].filter(Boolean)
  return <><b>{(diffs.length ? diffs : fallback).slice(0, 4).join(' · ')}</b><span>Your wording and links stay the same.</span></>
}

function Suggestion({
  m,
  showPreview,
  decide,
  shortcut,
  reverse,
  busy,
}: {
  m: Message
  showPreview: () => void
  decide: (accept: boolean) => void
  shortcut?: 'undo' | 'redo'
  reverse: (direction: 'undo' | 'redo') => void
  busy: boolean
}) {
  const [before, toggle] = useState(false)
  if (!m.change) return null
  const guided = !!m.coach?.step
  const name =
    m.change.field === 'projectDetails'
      ? 'Project'
      : m.change.field === 'details'
        ? 'Experience'
        : labels[m.change.field]
  return (
    <article className={'suggestion ' + (m.status || '')}>
      {(!m.status || before) && (
        <div className="suggest-head">
          {m.designOnly ? <PanelsTopLeft /> : <AlignLeft />}
          {m.designOnly ? 'Custom layout' : m.coach?.step ? m.coach.step.label : name}
          <span className="grow" />
          <button aria-expanded={before} onClick={() => toggle(!before)}>
            {m.designOnly ? (before ? 'Hide details' : 'Details') : before ? (m.status ? 'Hide change' : 'Hide original') : 'Compare'}
            <ChevronDown className={before ? 'flip' : ''} size={14} />
          </button>
        </div>
      )}
      {m.designOnly && !m.status && !before && (
        <div className="layout-note">
          <DesignSummary resume={JSON.parse(m.change.value)} before={m.before} />
          <button type="button" className="mobile quiet" onClick={showPreview}>View PDF</button>
        </div>
      )}
      {((!m.status && !m.designOnly) || before) && <ChangeList message={m} compare={before} />}
      {m.impact && (!m.status || before) && (!guided || before || m.impact.from !== m.impact.to) && (
        <div className="impact">
          PDF ·{' '}
          {m.impact.from === m.impact.to
            ? 'Stays at ' + m.impact.to + ' page' + (m.impact.to === 1 ? '' : 's')
            : m.impact.from + ' → ' + m.impact.to + ' pages'}
          {m.impact.note && <small>{m.impact.note}</small>}
        </div>
      )}
      {m.impact?.continuation && (!m.status || m.status === 'applied') && (
        <div className="impact">Page 2 starts with {m.impact.continuation}</div>
      )}
      <footer>
        {m.status ? (
          <span className="decision">
            {m.status === 'applied' && <Check />}
            <span>
              {m.status === 'applied'
                ? 'Applied'
                : m.status === 'undone'
                  ? 'Undone'
                  : m.status === 'outdated'
                    ? 'Earlier version'
                    : 'Discarded'}
            </span>
            {m.status === 'applied' && !before && m.impact && m.impact.from !== m.impact.to && (
              <span>
                PDF · {m.impact.from} → {m.impact.to} {m.impact.to === 1 ? 'page' : 'pages'}
              </span>
            )}
            {!before && (
              <button className="quiet" onClick={() => toggle(true)}>
                View change
              </button>
            )}
            {shortcut && (
              <button className="quiet" disabled={busy} onClick={() => reverse(shortcut)}>
                {shortcut === 'undo' ? 'Undo' : 'Redo'}
              </button>
            )}
          </span>
        ) : (
          <>
            <button className="primary" disabled={busy} onClick={() => decide(true)}>
              <Check />
              {guided ? 'Save' : 'Apply change'}
            </button>
            <button className="quiet" disabled={busy} onClick={() => decide(false)}>
              {guided ? 'Skip' : 'Discard'}
            </button>
          </>
        )}
      </footer>
    </article>
  )
}

// randomUUID is restricted to secure contexts. Local network previews
// still have getRandomValues, so keep the same UUID v4 format for retries.
function newTurnId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return crypto.randomUUID()
  if (!globalThis.crypto?.getRandomValues) return
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

type ChatProps = {
  hasDesignTool: boolean
  designAction?: Ref<() => void>
  shortenAction?: Ref<(text: string) => void>
  showPreview: () => void
  drafts: Map<string, string>
  manageChats?: () => void
  checkPDF: () => void
  limited: boolean
  sharedLimit: boolean
  projectTitle: string
  resetLabel: string
  editManually: () => void
  download: () => void
  editField: (path: string, text?: string) => void
  editTarget: () => void
  editPreferences: () => void
  thread: Thread
  resume: Resume
  version: number
  busy: boolean
  ready: boolean
  selection: string
  staleSelection: boolean
  clear: (expected: string) => void
  ai: boolean
  reviewFirst: boolean
  start?: () => void
  firstMessage?: string
  originalLink?: () => void
  sampleKimi?: boolean
  signIn?: () => void
  settings: () => void
  upload: () => void
  action: (body: object, controls?: ChatControls) => Promise<boolean>
  guide: () => void
  hints: import('../shared/guide.ts').Question[]
  addDetail?: () => void
  pages: number
}
export function Chat({
  designAction,
  hasDesignTool,
  shortenAction,
  showPreview,
  drafts,
  manageChats,
  checkPDF,
  limited,
  sharedLimit,
  projectTitle,
  resetLabel,
  editManually,
  download,
  editField,
  editTarget,
  editPreferences,
  thread,
  resume,
  version,
  busy,
  ready,
  selection,
  staleSelection,
  clear,
  ai,
  reviewFirst,
  settings,
  start,
  firstMessage,
  originalLink,
  sampleKimi,
  signIn,
  upload,
  action,
  pages,
  guide,
  hints,
  addDetail,
}: ChatProps) {
  const [restored] = useState(() => {
    const failed = recoverAttempt(thread.id)
    if (!failed || thread.messages.some(m => m.turnId === failed.turnId)) return
    return failed
  })
  const [draft, setDraft] = useState(() => drafts.get(thread.id) ?? restored?.text ?? '')
  useEffect(() => {
    if (draft) drafts.set(thread.id, draft)
    else drafts.delete(thread.id)
  }, [drafts, thread.id, draft])
  const [direct, setDirect] = useState(() => preferences.getItem('studio:edits') !== 'review')
  const reviewIndex = ai || signIn ? -1 : pendingCoachIndex(thread.messages, version)
  const guidedReview = thread.messages[reviewIndex]
  const pendingIndex = thread.messages.findLastIndex((m) => m.change && !m.status && m.base === version)
  const reviewing = pendingIndex >= 0
  const threadRef = { thread: thread.id, revision: thread.revision ?? 0 }
  const [historyNote, noteHistory] = useState('')
  const reverse = (direction: 'undo' | 'redo') =>
    action({ type: 'reverseEdit', direction, ...threadRef })
  const pendingAnswer = useRef<HTMLDivElement>(null)
  function showPending() {
    pendingAnswer.current?.scrollIntoView({ block: 'start' })
    pendingAnswer.current
      ?.querySelector<HTMLButtonElement>('.suggest-head button')
      ?.focus({ preventScroll: true })
  }
  const coach = ai || signIn ? undefined : activeCoaching(thread.messages, version)
  const inCoach = !selection && !!coach?.step
  const hasWork = !!(resume.projects.length || resume.experience.length)
  const instant = ai ? !reviewFirst : direct && !reviewing && !inCoach
  const target = coach?.step?.target
  const [pending, setPending] = useState('')
  const [stage, setStage] = useState<ChatStage>('reading')
  const [streamText, setStreamText] = useState('')
  const activeTurn = useRef<AbortController | null>(null)
  useEffect(() => () => activeTurn.current?.abort(), [])
  const log = useRef<HTMLDivElement>(null)
  const [showLatest, setShowLatest] = useState(false)
  const readingEarlier = useRef(false)
  function updateScroll() {
    const el = log.current
    if (!el?.clientHeight) return
    const away = el.scrollHeight - el.clientHeight - el.scrollTop > 90
    readingEarlier.current = away
    setShowLatest(away)
  }
  useEffect(() => {
    // Rotating a phone or opening the keyboard can move the last reply
    // off screen without firing a scroll event.
    let initialSize = true
    const observer = new ResizeObserver(() => {
      const el = log.current
      if (!el?.clientHeight) return
      if (!initialSize && !readingEarlier.current && el.querySelector('.answer, .turn-progress'))
        el.scrollTop = el.scrollHeight
      initialSize = false
      updateScroll()
    })
    if (log.current) observer.observe(log.current)
    return () => observer.disconnect()
  }, [])
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (selection) input.current?.focus()
  }, [selection])
  useEffect(() => {
    if (pending) readingEarlier.current = false
    if (readingEarlier.current) return
    if (log.current && (thread.messages.length >= 2 || pending || thread.messages.at(-1)?.status)) {
      const last = log.current.lastElementChild as HTMLElement | null
      const height = log.current.clientHeight
      log.current.scrollTop =
        !pending && !reviewing && last && last.offsetHeight > height
          ? log.current.scrollTop +
            last.getBoundingClientRect().top -
            log.current.getBoundingClientRect().top -
            12
          : log.current.scrollHeight
    }
  }, [thread.messages.length, pending, reviewing, thread.messages.at(-1)?.status])
  useEffect(() => {
    const el = log.current
    if (!streamText || !el || readingEarlier.current) return
    const frame = requestAnimationFrame(() => {
      if (!readingEarlier.current) el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [streamText])
  const [failed, setFailed] = useState(restored?.text ?? '')
  const lastAttempt = useRef<Attempt | null>(restored ?? null)
  const started = useRef(false)
  useEffect(() => {
    if (!ai || !start || busy || started.current) return
    started.current = true
    start()
    if (firstMessage) void send(firstMessage)
    else if (!thread.messages.length) void send('Help me build my résumé, one question at a time.')
  }, [start, ai, busy])
  const unanswered = ai ? unansweredRequest(thread.messages.slice(thread.contextStart ?? 0)) : undefined
  const resending = !!pending && pending === unanswered
  const quote = selection ? selectionMarker + '“' + selection + '”' : ''
  // The sent quote belongs to the bubble. A follow-up typed during the
  // response is a separate draft, even if the first request fails.
  const sendingQuote = !!quote && pending.endsWith(quote)
  const excess = draft.length + (sendingQuote ? 0 : quote.length) - 8000
  const auditTips = ai && hasWork && !thread.messages.length && !pending && !selection && !thread.jobDescription
    ? auditResume(resume)
    : []
  const atLimit = chatFull(thread.messages.length)
  useImperativeHandle(designAction, () => () => {
    if (ai && !reviewing && !selection) void send(designRequest)
  })

  const styles = [
    ['Shorter', 'Shorten this without losing the facts.'],
    ['Stronger', 'Make this stronger without changing the facts.'],
    ['Plain language', 'Rewrite this in plain language. Keep the facts the same.'],
  ] as const
  function rewrite(value: string, prompt: string) {
    if (!value || value.length > maxSelectionLength || atLimit || staleSelection) return
    void send(prompt + ' Show me a preview.' + selectionMarker + '“' + value + '”', false, true)
  }
  useImperativeHandle(shortenAction, () => text => rewrite(text, styles[0][1]))
  function styleChoices(value: string) {
    return <div className="rewrite-choices" role="group" aria-label="Preview a rewrite">
      {styles.map(([label, prompt]) =>
        <button type="button" disabled={busy || staleSelection} key={label}
          onClick={() => rewrite(value, prompt)}>{label}</button>
      )}
    </div>
  }
  const last = thread.messages.at(-1)
  const prior = thread.messages.at(-2)
  const rejected = last?.from === 'studio' && !last.change && prior?.from === 'you' &&
    last.base === version && /unchanged|couldn’t|could not|left (it|the|that)|didn’t change/i.test(last.text)
  const blockedText = splitSelection(failed || (rejected ? prior.text : '')).selection
  const recovery = blockedText && !staleSelection && !reviewing ? textTargets(resume)(blockedText) : undefined
  const alternative = useMemo(() => {
    if (!ai || !last?.change || !last.before || last.designOnly) return
    const applied = editShortcut(last, version) === 'undo'
    if (!applied && (last.status || last.base !== version)) return
    const {field, value} = last.change
    let line: string | undefined
    if (field === 'document') line = changedLine(JSON.parse(last.before), JSON.parse(value))?.text
    if (field === 'summary') line = value
    if (field === 'details' || field === 'projectDetails') {
      const old = last.before.split('\n')
      const updates = value.split('\n').filter((text,i) => text !== old[i])
      if (updates.length === 1) line = updates[0]
    }
    if (line && line.length <= maxSelectionLength && !line.includes('\n')) return line
  }, [ai, last, version])

  async function send(text = draft, retry = false, preview = false) {
    if (staleSelection && (text === draft || retry)) return
    if (
      !text.trim() ||
      busy ||
      activeTurn.current ||
      (atLimit && text !== unanswered) ||
      (text === draft && excess > 0)
    )
      return
    if (signIn) return signIn()
    noteHistory('')
    const direction = !retry && !selection && text === draft && editCommand(text)
    if (direction) {
      if (reviewing) {
        showPending()
        noteHistory('Apply or discard the preview first. Your saved résumé is unchanged.')
      } else if (!thread.messages.some((m) => editShortcut(m, version) === direction)) {
        noteHistory(
          'There’s no recent change to ' +
            direction +
            ' in this chat. Open Past versions to see earlier changes.',
        )
      } else {
        if (!(await reverse(direction))) return
        noteHistory(direction === 'undo' ? 'Undid the last chat edit.' : 'Reapplied the last chat edit.')
      }
      setDraft((current) => (current === text ? '' : current))
      setFailed('')
      input.current?.focus()
      return
    }
    // Bind typed decisions to the same visible proposal and version as the buttons.
    const accept = reviewing && !retry && !selection && text === draft ? reviewDecision(text) : undefined
    if (ai && reviewing && pendingIndex === thread.messages.length - 1 && !selection && text === draft && /^(?:yes|no|yep|ok(?:ay)?|sure|looks good|sounds good)[.! ]*$/i.test(text.trim())) {
      noteHistory('Do you mean the preview? Say “apply it” to save it or “keep the original” to discard it.')
      showPending()
      return
    }
    if (accept !== undefined) {
      const ok = await action({ type: 'reply', index: pendingIndex, accept, ...threadRef })
      if (ok) {
        setDraft((current) => (current === text ? '' : current))
        setFailed('')
        if (pendingIndex < thread.messages.length - 1)
          noteHistory(accept ? 'Change saved.' : 'Preview discarded. Your saved résumé is unchanged.')
      }
      input.current?.focus()
      return
    }
    if (limited) return noteHistory('AI resets ' + resetLabel + '. You can still edit and download.')
    const request = !retry && selection && text === draft ? text + quote : text
    const sentDraft = (!preview && text === draft) || (retry && text === draft + quote)
    const controller = new AbortController()
    const previous = lastAttempt.current
    const revision = thread.revision ?? 0
    const turnId =
      previous?.text === request && previous.version === version && previous.revision === revision
        ? previous.turnId
        : newTurnId()
    if (!turnId) {
      noteHistory('This browser couldn’t start a message. Your draft is still here. Try an updated browser or an HTTPS connection.')
      return
    }
    const previewOnly = preview || !!(previous?.text === request && previous.preview)
    lastAttempt.current = { text: request, turnId, version, revision, preview: previewOnly }
    activeTurn.current = controller
    setStage('reading')
    setStreamText('')
    if (sentDraft) setDraft('')
    setPending(request)
    setFailed('')
    const success = await action(
      {
        type: 'chat',
        thread: thread.id,
        text: request,
        turnId,
        revision,
        ai,
        direct: instant && !previewOnly,
      },
      ai
        ? {
            onFailure: retryable => { if (lastAttempt.current) lastAttempt.current.retryable = retryable },
            progress: setStage,
            onDelta: (delta) => setStreamText((prev) => prev + delta),
            onResetStream: () => setStreamText(''),
            signal: controller.signal,
          }
        : undefined,
    )
    activeTurn.current = null
    if (!success) {
      if (lastAttempt.current && !controller.signal.aborted) rememberAttempt(thread.id, lastAttempt.current)
      if (sentDraft && quote && input.current?.value && request.endsWith(quote)) clear(selection)
      if (sentDraft || firstMessage === request) setDraft((current) => current || draft || request)
      if (!controller.signal.aborted || !sentDraft || input.current?.value) setFailed(request)
    } else {
      rememberAttempt(thread.id)
      lastAttempt.current = null
      if (sentDraft || (quote && request.endsWith(quote))) clear(selection)
    }
    setPending('')
    setStreamText('')
    // Do not reopen a dismissed phone keyboard or steal focus from another control.
    if (!readingEarlier.current && !document.querySelector('dialog[open]') &&
        !matchMedia('(pointer: coarse)').matches &&
        (document.activeElement === document.body || document.activeElement?.closest('.composer')))
      input.current?.focus({ preventScroll: true })
  }
  return (
    <>
      <div
        ref={log}
        className="conversation"
        role="log"
        aria-label="Chat messages"
        onScroll={updateScroll}
      >
        {originalLink && !pending && <button className="quiet original-link" disabled={busy} onClick={originalLink}>Open original résumé</button>}
        {!thread.messages.length && !pending && !signIn && selection && (
          <div className="empty chat-intro">
            <Mark size={38} />
            <h2>What would you like to change?</h2>
            <p>
              {ai
                ? 'Ask a question about your selection or tell me how you’d like it to read.'
                : 'To use your own wording, type “Replace this with …”'}
            </p>
          </div>
        )}
        {!thread.messages.length && !pending && !signIn && !selection && thread.jobDescription && (
          <div className="empty chat-intro">
            <BriefcaseBusiness size={34} />
            <h2>How do you match this job?</h2>
            <strong className="job-intro">{thread.jobDescription.split('\n', 1)[0]}</strong>
            <p>I’ll show you where your experience matches the job and what might be missing. Your résumé stays as it is.</p>
            <button className="primary" disabled={busy} onClick={() => send(fitRequest)}>
              See how I match
            </button>
          </div>
        )}
        {!thread.messages.length && !pending && !signIn && !selection && !thread.jobDescription && (
          <div className="empty chat-intro">
            <Mark size={38} />
            <h2>{hasWork ? 'Where should we start?' : 'Let’s build your résumé'}</h2>
            <p>
              {hasWork
                ? resume.role && resume.role.length <= 65
                  ? <>I’ll suggest what to highlight on your <b>{resume.role}</b> résumé.</>
                  : 'I can read through your résumé and suggest one place to start.'
                : 'Tell me about the job you want. We’ll find the right words for your experience together.'}
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => send(hasWork ? 'Review my résumé' : 'Build my résumé in chat')}
            >
              {hasWork ? 'Review my résumé' : 'Help me get started'}
            </button>
            {auditTips.length > 0 && (
              <div className="audit-tips" role="group" aria-label="Ideas for your résumé">
                <small className="audit-heading">Or pick one thing to work on</small>
                {auditTips.slice(0, 1).map((tip) => (
                  <button
                    key={tip.id}
                    type="button"
                    className="audit-tip"
                    disabled={busy}
                    onClick={() => 'field' in tip ? editField(tip.field) : send(tip.prompt)}
                  >
                    <b>{tip.label}</b>
                    <span>{tip.detail}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {ai && hasWork && !thread.jobDescription && !pending && !reviewing && !selection && thread.messages.length <= 1 && (
          <button className="quiet after-import" disabled={busy} onClick={editTarget}>
            <BriefcaseBusiness /> Applying to a particular job?
          </button>
        )}
        {thread.messages.map((m, i) =>
          m.from === 'you' ? (
            <UserMessage key={i} text={m.text} onResize={updateScroll} />
          ) : (
            <div
              className="answer"
              ref={i === pendingIndex ? pendingAnswer : undefined}
              key={i}
              hidden={resending && i === thread.messages.length - 1}
            >
              {!(m.coach && m.change && m.status && !m.text.includes('couldn’t check')) && (
                <>
                  <strong>
                    <Mark size={20} />
                    {m.provider === 'kimi' || (sampleKimi && m.text === demoEdit.text) ? 'Kimi' : 'Studio'}
                  </strong>
                  <p>{m.text}</p>
                  {m.change && m.base && !m.status && <small className="change-destination">Preview for {projectTitle} · version {m.base}</small>}
                  {m.status === 'applied' && m.base && <small className="change-destination">Saved to {m.savedTitle || projectTitle} · version {m.reappliedAt ?? m.base + 1}</small>}
                  {m.jobEvidence && (
                    <details className="fit-review">
                      <summary>How your experience matches ({m.jobEvidence.length})</summary>
                      {m.jobEvidence.map(row => (
                        <div key={row.requirement}>
                          <b>{row.requirement}</b>
                          <small>{row.quote ? (row.partial ? 'Related experience' : 'In your résumé') + ' · ' + row.source : 'No clear example found'}</small>
                          {row.quote && <blockquote>{row.quote}</blockquote>}
                        </div>
                      ))}
                      {(m.base !== version || i < (thread.contextStart ?? 0)) && <small>This comparison is from an earlier version. Check again to see what’s changed.</small>}
                    </details>
                  )}
                  {m.jobEvidence && ai && thread.jobDescription && i >= (thread.contextStart ?? 0) &&
                    i === thread.messages.length-1 && m.base === version && !draft && !selection && !pending && !reviewing && canPrioritize(resume) &&
                    <button className="quiet fit-next" disabled={busy} onClick={() => send(priorityRequest)}>Put my best points first</button>}
                </>
              )}
              {m.coach && !m.change && (
                <CoachNote
                  coach={m.coach}
                  active={m.coach === coach && inCoach}
                  send={send}
                  disabled={busy}
                />
              )}
              <Suggestion
                busy={busy}
                showPreview={showPreview}
                m={m}
                shortcut={reviewing ? undefined : editShortcut(m, version)}
                reverse={(direction) => {
                  noteHistory('')
                  void reverse(direction)
                }}
                decide={(accept) => {
                  noteHistory('')
                  void action({ type: 'reply', index: i, accept, ...threadRef })
                }}
              />
              {i === thread.messages.length - 1 && alternative && !selection && !pending && !atLimit && !draft && (
                <details className="rewrite-more">
                  <summary>Try another style</summary>
                  {styleChoices(alternative)}
                </details>
              )}
            </div>
          ),
        )}
        {pending && (
          <>
            {!resending && <UserMessage text={pending} onResize={updateScroll} />}
            {ai ? (
              streamText ? (
                <div className="answer streaming-answer" aria-live="polite">
                  <strong>
                    <Mark size={20} />
                    Kimi
                    <span className="stream-stage">{chatStages[stage]}</span>
                  </strong>
                  <p>
                    {streamText}
                    <span className="stream-caret" aria-hidden="true" />
                  </p>
                </div>
              ) : (
                <TurnProgress stage={stage} />
              )
            ) : (
              <div className="byline" role="status" aria-atomic="true">
                <LoaderCircle className="spin" aria-hidden="true" />
                {inCoach ? 'Thinking…' : 'Reading your résumé…'}
              </div>
            )}
          </>
        )}
      </div>
      <div className="composer-area">
        {ai && reviewing && !pending && <div className="mobile-decision">
          <button className="primary" disabled={busy} onClick={() => action({ type:'reply', index:pendingIndex, accept:true, ...threadRef })}><Check />Apply change</button>
          <button className="quiet" disabled={busy} onClick={() => action({ type:'reply', index:pendingIndex, accept:false, ...threadRef })}>Discard</button>
        </div>}
        {historyNote && (
          <p className="history-note" role="status">
            {historyNote}
          </p>
        )}
        {showLatest && (thread.messages.length > 0 || pending) && (
          <button
            className="jump-latest"
            aria-label="Jump to latest message"
            title="Jump to latest message"
            onClick={() => {
              if (log.current) log.current.scrollTop = log.current.scrollHeight
              readingEarlier.current = false
              setShowLatest(false)
            }}
          >
            <ArrowDown />
          </button>
        )}
        {signIn ? (
          <div className="kimi-signin">
            <p>
              Sign in to chat with Kimi, your AI résumé coach. You can use Edit without signing in.
            </p>
            <button className="primary" onClick={signIn} disabled={busy}>
              Sign in to chat
            </button>
          </div>
        ) : atLimit && !pending ? (
          <div className="kimi-signin">
            {reviewing ? (
              <>
                <p>This chat is full. Apply or discard the last change to continue.</p>
                <button className="primary" disabled={busy} onClick={showPending}>
                  Review pending change
                </button>
              </>
            ) : manageChats ? (
              <>
                <p>This chat is full. Delete an old chat to make room for a new one.</p>
                <button className="primary" disabled={busy} onClick={manageChats}>
                  Manage chats
                </button>
              </>
            ) : (
              <>
                <p>
                  This chat is full. The new chat keeps your résumé
                  {thread.jobDescription && ' and attached job'}.
                  {thread.coachingNote && ' I’ll keep your note about your goal and tone too.'} Earlier messages stay here.
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => action({ type: 'thread', continuation: threadRef })}
                >
                  Continue in new chat
                </button>
              </>
            )}
            {unanswered && (
              <button className="quiet" disabled={busy} onClick={() => send(unanswered)}>
                Ask Kimi about my last message
              </button>
            )}
          </div>
        ) : (
          <>
            {thread.messages.length >= maxChatMessages - 10 && !pending && !reviewing && (
              <div className="chat-continuation">
                <span>This chat is almost full. You’ll keep your résumé{thread.jobDescription && (thread.coachingNote ? ', job' : ' and job')}{thread.coachingNote && ' and goal'}.</span>
                <button disabled={busy} onClick={manageChats ?? (() => action({ type: 'thread', continuation: threadRef }))}>
                  {manageChats ? 'Manage chats' : 'Start fresh chat'}
                </button>
              </div>
            )}
            {reviewing && pendingIndex < thread.messages.length - 1 && !pending && (
              <button className="resume-coach" disabled={busy} onClick={showPending}>
                <AlignLeft /> Review pending change
              </button>
            )}
            {ai && thread.jobDescription && (
              <div className="attached-job">
                <button
                  disabled={busy || reviewing}
                  aria-label="Edit job description"
                  aria-description={thread.jobDescription.split('\n', 1)[0]}
                  onClick={editTarget}
                >
                  <BriefcaseBusiness />
                  <span aria-hidden="true">{thread.jobDescription.split('\n', 1)[0]}</span>
                </button>
              </div>
            )}
            {unanswered && !failed && !pending && !draft && !selection && (
              <button className="resume-coach" disabled={busy} onClick={() => send(unanswered)}>
                <MessageCircleQuestion /> Ask Kimi about my last message
              </button>
            )}
            {recovery && !pending && (
              <button className="resume-coach" disabled={busy} onClick={() => {
                clear(selection)
                editField(recovery.path, blockedText)
              }}>Edit this line manually</button>
            )}
            {limited && <div className="quota-note"><small>{sharedLimit ? 'Studio’s shared capacity resets' : 'AI resets'} {resetLabel}.</small><button className="quiet" disabled={busy} onClick={editManually}>Edit résumé</button><button className="quiet" disabled={busy || !ready} onClick={download}>Download</button></div>}
            {failed && lastAttempt.current?.retryable !== false && !limited && (
              <button
                className="quiet"
                disabled={busy || staleSelection}
                onClick={() => send(failed, true)}
              >
                Retry last request
              </button>
            )}
            {!ai && !inCoach && !reviewing && !selection && thread.messages.length > 0 && (
              <button className="resume-coach" disabled={busy} onClick={() => send('Review my résumé')}>
                <MessageCircleQuestion /> Coach me
              </button>
            )}
            {ai && !limited && !pending && !draft && !reviewing && !selection && !failed && !unanswered && (hasWork || thread.jobDescription) && thread.messages.length > 0 && (
              <div className="quick-chips" role="group" aria-label="Suggested actions">
                {thread.jobDescription && !last?.jobEvidence && prior?.text !== summaryPreview ? (
                  hasWork && thread.messages.length > (thread.contextStart ?? 0) && prior?.text === fitRequest ? (
                    <button type="button" disabled={busy} onClick={() => send(summaryPreview)}>
                      <AlignLeft size={13} /> Try a new summary
                    </button>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => send(fitRequest)}>
                      <BriefcaseBusiness size={13} /> See how I match
                    </button>
                  )
                ) : null}
                {hasWork && prior?.text !== readinessRequest && (
                  <button type="button" disabled={busy} onClick={() => send(readinessRequest)}>
                    <Check size={13} /> Ready to send?
                  </button>
                )}
                {hasWork && <button type="button" className="mobile" disabled={busy || !ready} onClick={download}>Download</button>}
              </div>
            )}
            <div className="composer">
              {selection && !sendingQuote && (
                <SelectedText
                  key={selection}
                  text={selection}
                  stale={staleSelection}
                  remove={() => {
                    clear(selection)
                    setFailed('')
                    input.current?.focus()
                  }}
                />
              )}
              {ai && selection && !pending && !draft && !staleSelection && styleChoices(selection)}
              <textarea
                ref={input}
                aria-invalid={excess > 0}
                aria-describedby={excess > 0 ? 'chat-too-long' : undefined}
                readOnly={!ai && !!pending}
                value={draft}
                aria-label="Message"
                enterKeyHint="enter"
                placeholder={
                  ai && pending
                    ? 'Write a follow-up…'
                    : selection
                      ? ai
                        ? 'Ask about this text or tell me what to change…'
                        : 'Try “Replace this with …”'
                      : ai
                        ? reviewing
                          ? 'What would you change in the preview?'
                          : !thread.messages.length && !hasWork
                            ? 'What kind of work are you looking for?'
                            : 'Ask a question or suggest a change…'
                        : guidedReview?.coach?.canRevise
                          ? 'To correct your answer, type “I meant…”'
                          : coach?.step
                            ? coach.step.hint + '…'
                            : reviewing
                              ? 'What would you like to change?'
                              : 'Ask me about your résumé…'
                }
                onChange={(e) => {
                  setDraft(e.target.value)
                  rememberAttempt(thread.id)
                  setFailed('')
                  noteHistory('')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing &&
                      (!matchMedia('(pointer: coarse)').matches || e.ctrlKey || e.metaKey)) {
                    e.preventDefault()
                    if (busy && draft.trim()) {
                      noteHistory('Your message is still here. Press Enter again when Send is ready.')
                      return
                    }
                    void send()
                  }
                }}
              />
              {excess > 0 && (
                <small className="too-long" role="alert" id="chat-too-long">
                  Shorten your message by {excess.toLocaleString()} characters
                  {ai ? ' or attach a job description from Chat tools' : ''}.
                </small>
              )}
              <div className="compose-controls">
                <ChatTools disabled={busy}>
                  {inCoach && (
                    <>
                      {target?.kind === 'bullet' && target.issue === 'duplicate' ? (
                        <button onClick={() => send('Remove repeated bullet')}>Remove repeat</button>
                      ) : (
                        target?.kind === 'bullet' &&
                        !coach?.noMetrics &&
                        target.issue !== 'length' && (
                          <button onClick={() => send('I don’t have numbers')}>No numbers</button>
                        )
                      )}
                      {target?.kind === 'field' && target.field === 'summary' && coach?.step?.quote && (
                        <button onClick={() => send('Remove summary')}>Omit summary</button>
                      )}
                      <button onClick={() => send('Stop coaching')}>
                        <Pause /> Pause
                      </button>
                    </>
                  )}
                  {ai && (
                    <button
                      onClick={() =>
                        send('Walk me through improving my résumé, one question at a time.')
                      }
                    >
                      <MessageCircleQuestion /> Review my résumé
                    </button>
                  )}
                  {ai && hasWork && (
                    <button onClick={() => send(readinessRequest)}>
                      <FileCheck2 /> Ready to send?
                    </button>
                  )}
                  {ai && (
                    <button onClick={editPreferences}>
                      <SlidersHorizontal /> My goal &amp; tone
                      {thread.coachingNote && <Check size={14} aria-hidden="true" />}
                    </button>
                  )}
                  {ai && !reviewing && !thread.jobDescription && (
                    <button onClick={editTarget}>
                      <BriefcaseBusiness /> Add job description
                    </button>
                  )}
                  {ai && !reviewing && thread.jobDescription && !!thread.messages.length && (
                    <button onClick={() => send(fitRequest)}><BriefcaseBusiness /> Check my match again</button>
                  )}
                  {ai && !reviewing && thread.jobDescription && canPrioritize(resume) && (
                    <button onClick={() => send(priorityRequest)}><AlignLeft /> Put my best points first</button>
                  )}
                  <button disabled={!ready} onClick={checkPDF}><FileCheck2 /> {pdfCheckTitle}</button>
                  {ai && !reviewing && thread.jobDescription && hasWork && (
                    <button onClick={() => send(summaryPreview)}>
                      <BriefcaseBusiness /> Try a new summary
                    </button>
                  )}
                  {ai && !hasDesignTool && !reviewing && hasWork && (
                    <button onClick={() => send(designRequest)}><PanelsTopLeft /> Restyle page</button>
                  )}
                  {ai && (
                    <button disabled={!ready} onClick={() => send('Check my layout')}>
                      <ScanLine /> Check spacing &amp; fit
                    </button>
                  )}
                  {ai && pages > 1 && (
                    <button disabled={!ready} onClick={() => send('Fit my résumé on one page')}>
                      <Minimize2 /> Fit to one page
                    </button>
                  )}
                  {!ai && !reviewing && (
                    <>
                      {(hints.length > 0 || !!thread.skipped?.length) && (
                        <button onClick={guide}>
                          <ClipboardList /> Fill gaps
                        </button>
                      )}
                      <button disabled={!ready} onClick={() => send('Check my layout')}>
                        <ScanLine /> Check spacing &amp; fit
                      </button>
                      {pages > 1 ? (
                        <button disabled={!ready} onClick={() => send('Fit my résumé on one page')}>
                          <Minimize2 /> Fit to one page
                        </button>
                      ) : addDetail ? (
                        <button disabled={!ready} onClick={addDetail}>
                          <Plus /> Add detail
                        </button>
                      ) : (
                        <button disabled={!ready} onClick={() => send('Use compact spacing')}>
                          <Minimize2 /> Compact spacing
                        </button>
                      )}
                    </>
                  )}
                  <button onClick={upload}>
                    <Paperclip /> Import résumé
                  </button>
                  {ai && <button aria-haspopup="dialog" onClick={settings}><SlidersHorizontal /> Chat settings</button>}
                </ChatTools>
                {!ai && <button className="model" aria-haspopup="dialog" onClick={settings} disabled={busy}>
                  <MessageCircleQuestion /> Chat help
                </button>}
                <span className="grow" />
                {!ai && !inCoach && !reviewing && (
                  <button
                    className="edit-mode"
                    disabled={busy}
                    title={
                      instant
                        ? 'Switch to Ask first to review edits before saving.'
                        : 'Switch to Auto-save to save edits as you go.'
                    }
                    onClick={() => {
                      preferences.setItem('studio:edits', direct ? 'review' : 'direct')
                      setDirect(!direct)
                    }}
                  >
                    {instant ? 'Auto-save' : 'Ask first'}
                  </button>
                )}
                {ai && pending ? (
                  <button
                    className="send stop"
                    aria-label="Stop response"
                    title="Stop response"
                    onClick={() => activeTurn.current?.abort()}
                  >
                    <Square fill="currentColor" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    className="send"
                    aria-label="Send message"
                    title="Send message"
                    disabled={busy || !draft.trim() || excess > 0 || atLimit || staleSelection || (limited && !editCommand(draft) && !(reviewing && reviewDecision(draft) !== undefined))}
                    onClick={() => send()}
                  >
                    <ArrowUp />
                  </button>
                )}
              </div>
            </div>
            {ai && (
              <small className="kimi-notice">
                {thread.coachingNote && (
                  <button className="saved-note" disabled={busy} onClick={editPreferences}>
                    Edit goal &amp; tone
                  </button>
                )}
                {reviewing
                  ? 'This is a preview. Apply the change to save it.'
                  : reviewFirst
                    ? 'You’ll review each change before it’s saved.'
                    : 'Most edits save automatically. Undo the last one in chat.'}
              </small>
            )}
          </>
        )}
      </div>
    </>
  )
}
