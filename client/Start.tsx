import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Upload,
  Check,
  Search,
} from 'lucide-react'
import { Mark } from './components.tsx'
import { PaperSkeleton, useProof } from './DocumentProof.tsx'
import { blank, templates, withTemplate, sectionName, entryKeys, maxDocumentPages, type Resume } from '../shared/resume.ts'
import { categories, designs, earlyCareerRole, recommend, type Template, type Category } from '../shared/templates.ts'
import { questions } from '../shared/guide.ts'

function thumbnail(name: Template) {
  return '/templates/' + name + '.png'
}
type GalleryProps = {
  reviewing?: boolean
  source: Resume
  busy: boolean
  start?: boolean
  showDraft?: boolean
  apply: (r: Resume) => void
}
export function Gallery({ source, busy, start, showDraft, apply, reviewing }: GalleryProps) {
  const [category, filter] = useState<Category>('All')
  const [query, search] = useState('')
  const [selection, pick] = useState<Template>(source.template)
  const [showPage, setShowPage] = useState(false)
  const holder = useRef<HTMLDivElement>(null)
  const personalize =
    (!start || showDraft) &&
    Boolean(
      source.name ||
      source.contact ||
      entryKeys(source).some((key) => source[key]?.length) ||
      source.summary ||
      source.skills ||
      source.role ||
      source.credentials,
    )
  const choices = templates.filter(
    (t) =>
      (category === 'All' || designs[t].groups.includes(category)) &&
      (t + ' ' + designs[t].forWhom + ' ' + designs[t].groups.join(' '))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const draft = (t: Template) => withTemplate(source, t)
  const review = useMemo(
    () => (personalize ? draft(selection) : undefined),
    [source, selection, personalize],
  )
  const { proof, error, retry, loading } = useProof(review)
  useEffect(() => {
    if (holder.current && proof) holder.current.replaceChildren(proof.canvas)
  }, [proof, error])
  const active = designs[selection]
  const visibleSections =
    personalize && proof?.template === selection ? proof.layout.sectionNames : undefined
  // Show the substantive differences even when several designs open with a summary.
  const sequence =
    visibleSections
      ?.filter((name) => name !== sectionName(source, 'summary'))
      .slice(0, 2)
      .join(' → ') || active.forWhom
  return (
    <div className={'gallery' + (showPage ? ' showing-page' : '')}>
      <div className="catalog">
        <div className="find">
          <Search />
          <input
            aria-label="Search templates"
            placeholder="Find a layout"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {(query || category !== 'All') && choices.length > 0 && (
            <button className="clear-gallery" onClick={() => { search(''); filter('All') }}>Clear filters</button>
          )}
        </div>
        <details className="filter-options"><summary>Filter layouts{category !== 'All' ? ' · ' + category : ''}</summary>
        <div className="filters">
          {categories.map((c) => (
            <button key={c} aria-pressed={category === c} onClick={() => filter(c)}>
              {c}
            </button>
          ))}
        </div>
        </details>
        <div className="tiles">
          {choices.map((t) => (
            <button
              key={t}
              className="tile"
              aria-label={t + ' · ' + designs[t].forWhom}
              aria-pressed={selection === t}
              onClick={() => pick(t)}
            >
              <span className="tint Ink">
                <img src={thumbnail(t)} alt="" />
                {selection === t && (
                  <i>
                    <Check />
                  </i>
                )}
              </span>
              <b>{t}</b>
              <small>{designs[t].forWhom}</small>
            </button>
          ))}
          {!choices.length && (
            <div className="no-layout">
              No matching layouts.{' '}
              <button
                className="outline"
                onClick={() => {
                  search('')
                  filter('All')
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="choice">
        <div className="proof">
          {!personalize ? (
            <img src={thumbnail(selection)} alt={selection + ' sample'} />
          ) : error ? (
            <div>
              <p>{error}</p>
              <button className="outline" onClick={retry}>
                Retry preview
              </button>
            </div>
          ) : proof?.template === selection ? (
            <div ref={holder} aria-label="First page of your draft" />
          ) : (
            <PaperSkeleton />
          )}
        </div>
        <div className="choice-summary">
          <div>
            <h3>{selection}</h3>
            <small>
              {reviewing ? 'Includes suggested changes · ' : ''}
              {personalize
                ? error
                  ? 'Preview unavailable'
                  : proof?.template === selection
                    ? 'Your preview · ' +
                      proof.layout.pages +
                      ' ' +
                      (proof.layout.pages === 1 ? 'page' : 'pages')
                    : 'Preparing preview…'
                : 'Sample preview'}
              {sequence && <span className="section-sequence">{sequence}</span>}
            </small>
          </div>
          <button
            className="outline show-proof"
            aria-pressed={showPage}
            onClick={() => setShowPage(!showPage)}
          >
            {showPage ? 'All layouts' : 'View page'}
          </button>
          <button
            className="primary"
            disabled={
              busy ||
              (personalize &&
                (loading ||
                  !!error ||
                  !proof ||
                  proof.template !== selection ||
                  proof.layout.pages > maxDocumentPages))
            }
            onClick={() => apply(draft(selection))}
          >
            {start ? 'Continue' : 'Use template'} <ArrowRight />
          </button>
        </div>
      </div>
    </div>
  )
}

export function StartForm({
  initial,
  notes,
  signedIn,
  busy,
  create,
  browse,
  upload,
}: {
  initial?: Template
  upload: (template?: Template) => void
  notes?: (seed: Resume, locked: boolean) => void
  signedIn: boolean
  busy: boolean
  create: (title: string, r: Resume, chat?: boolean) => void
  browse: (template: Template) => void
}) {
  const [role, setRole] = useState('')
  const [name, setName] = useState('')
  const [stage, setEarly] = useState<boolean>()
  const early = stage ?? earlyCareerRole(role)
  const suggested = initial ?? recommend(role, early)
  const seed = (): Resume => ({
    ...blank(),
    name: name.trim(),
    role: role.trim(),
    ...(notes && !initial
      ? { structure: { header: 'Open', sections: 'Stacked', entries: 'Stacked' } as const }
      : { template: suggested }),
    earlyCareer: early,
  })
  return (
    <form
      className="start-form"
      onSubmit={(e) => {
        e.preventDefault()
        create(role.trim() || 'My résumé', seed())
      }}
    >
      <p>Start with what you know. You can skip details and add them later.</p>
      <label>
        Your name
        <input
          maxLength={120}
          name="applicant" autoComplete="name" placeholder="Full name…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Target role
        <input
          maxLength={72}
          name="target" autoComplete="organization-title" placeholder="e.g. Graphic designer…"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        />
      </label>
      <div className="stage">
        {['Student or just starting out', 'Experienced'].map((s, i) => (
          <button
            key={s}
            type="button"
            aria-pressed={(stage ?? (early ? true : undefined)) === (i === 0)}
            onClick={() => setEarly(i === 0)}
          >
            {s}
          </button>
        ))}
      </div>
      {notes && !initial ? (
        <div className="auto-layout">
          <span>Decide on the layout later</span>
          <button type="button" className="quiet" onClick={() => browse(suggested)}>Choose a template</button>
        </div>
      ) : (
        <div className="suggested">
          <img src={thumbnail(suggested)} width="45" height="64" alt="" />
          <div>
            <small>{initial ? 'Your choice' : 'Suggested template'}</small>
            <b>{suggested}</b>
          </div>
          <span className="grow" />
          <button type="button" onClick={() => browse(suggested)}>Change</button>
        </div>
      )}
      <div className="start-methods">
        <button
          className="primary"
          type="button"
          disabled={busy}
          onClick={() => create(role.trim() || 'My résumé', seed(), true)}
        >
          Start with chat <ArrowRight />
        </button>
        <button type="submit" className="outline" disabled={busy}>
          Fill in a form
        </button>
      </div>
      <small>
        {notes
          ? 'Kimi asks one question at a time.' + (signedIn ? '' : ' Sign in to chat.') + ' The form works without AI.'
          : 'Chat walks you through one question at a time. You can also fill in your details yourself.'}
      </small>
      <div className="other-starts">
        {notes && <button type="button" disabled={busy} onClick={() => notes(seed(), !!initial)}>Start from rough notes</button>}
        <button type="button" disabled={busy} onClick={() => upload(initial ?? (notes ? undefined : suggested))}>
          <Upload /> {initial || !notes ? 'Import into ' + suggested : 'Import a résumé'}
        </button>
      </div>
    </form>
  )
}

export function Guide({
  r,
  save,
  finish,
  skipped,
  busy,
}: {
  r: Resume
  save: (next: Resume) => Promise<boolean>
  finish: (skips: string[]) => void
  skipped: string[]
  busy: boolean
}) {
  const [skips, skip] = useState<string[]>(skipped)
  const [issue, show] = useState('')
  const remaining = questions(r).filter((q) => !skips.includes(q.id))
  const item = remaining[0]
  if (!item)
    return (
      <div className="guide">
        <Mark />
        <h2>Ready for a read-through</h2>
        <p>Check dates and contact information in the preview. You can always add more in Edit.</p>
        {questions(r).length > 0 && <button onClick={() => skip([])}>Revisit skipped questions</button>}
        <button className="primary" disabled={busy} onClick={() => finish(skips)}>
          Return to chat
        </button>
      </div>
    )
  return (
    <form
      className="guide"
      key={item.id + ':' + item.fields.map((field) => field.key).join(',')}
      onSubmit={async (e) => {
        e.preventDefault()
        const answers = Object.fromEntries(
          [...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v),
        )
        if (!Object.keys(answers).length) {
          show('Type an answer or skip this question.')
          return
        }
        show('')
        await save(item.save(answers))
      }}
    >
      <div className="guide-title">
        <Mark size={23} />
        Profile guide <span className="grow" />
        <button type="button" disabled={busy} onClick={() => finish(skips)}>
          Close
        </button>
      </div>
      <small>
        {remaining.length} {remaining.length === 1 ? 'question' : 'questions'} left · Skip anything that
        doesn’t apply
      </small>
      <h2>{item.title}</h2>
      <p>{item.why}</p>
      {item.fields.map((f) => (
        <label key={f.key}>
          {f.label}
          {f.long ? (
            <textarea name={f.key} placeholder={f.hint} maxLength={f.limit} rows={4} />
          ) : (
            <input name={f.key} placeholder={f.hint} maxLength={f.limit} />
          )}
        </label>
      ))}
      {issue && <small>{issue}</small>}
      <div className="row">
        <button type="submit" className="primary" disabled={busy}>
          Save & continue <ArrowRight />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            show('')
            skip((prev) => [...prev, item.id])
          }}
        >
          Skip for now
        </button>
      </div>
      <small>
        Your answers are saved to this résumé. You can go back to an earlier copy in Past versions.
      </small>
    </form>
  )
}
