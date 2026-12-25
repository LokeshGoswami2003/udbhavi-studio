import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Upload,
  Check,
  ChevronRight,
  FilePlus2,
  LayoutTemplate,
  LoaderCircle,
  ShieldCheck,
  Search,
} from 'lucide-react'
import { Mark } from './components.tsx'
import { loadPdf } from './io.ts'
import { blank, templates, applyChange, labels, type Resume, type Layout } from '../shared/resume.ts'
import { categories, designs, recommend, type Template, type Category } from '../shared/templates.ts'
import { questions } from '../shared/guide.ts'

function thumbnail(name: Template) {
  return '/templates/' + name + '.png'
}
export function Welcome({
  upload,
  scratch,
  sample,
  login,
  browse,
}: {
  upload: () => void
  scratch: () => void
  sample: () => void
  login: () => void
  browse: () => void
}) {
  return (
    <div className="welcome">
      <div className="welcome-bar">
        <div className="brand">
          <Mark size={32} />
          <span>Udbhavi</span>
        </div>
        <div className="grow" />
        <button className="outline" onClick={login}>
          Sign in
        </button>
      </div>
      <div className="welcome-body">
        <div className="intro">
          <h1>
            Let’s build your
            <br />
            <em>résumé.</em>
          </h1>
          <p>
            Bring an existing draft or start with a few questions. Review every edit as it appears on the
            page.
          </p>
          <div className="start-options">
            <button onClick={upload}>
              <i>
                <Upload />
              </i>
              <span>
                Import a résumé<small>PDF, DOCX, TXT or Studio JSON</small>
              </span>
              <ArrowRight />
            </button>
            <button onClick={scratch}>
              <i>
                <FilePlus2 />
              </i>
              <span>
                Start from scratch<small>Tell us about your background</small>
              </span>
              <ArrowRight />
            </button>
            <button onClick={browse}>
              <i>
                <LayoutTemplate />
              </i>
              <span>
                Browse templates<small>{templates.length} layouts for different careers</small>
              </span>
              <ArrowRight />
            </button>
          </div>
          <button className="try" onClick={sample}>
            Explore sample <ChevronRight />
          </button>
        </div>
        <div className="showcase" aria-hidden="true">
          <div className="papers">
            {(['Modern', 'Studio', 'Editorial'] as Template[]).map((t) => (
              <img src={thumbnail(t)} key={t} alt="" />
            ))}
          </div>
          <div className="showcase-caption">
            <ShieldCheck /> Your original file stays on your device.
          </div>
        </div>
      </div>
    </div>
  )
}

type GalleryProps = { source: Resume; busy: boolean; start?: boolean; apply: (r: Resume) => void }
export function Gallery({ source, busy, start, apply }: GalleryProps) {
  const [category, filter] = useState<Category>('All')
  const [query, search] = useState('')
  const [selection, pick] = useState<Template>(source.template)
  const [proof, setProof] = useState<{ canvas: HTMLCanvasElement; layout: Layout; template: Template }>()
  const [error, setError] = useState('')
  const holder = useRef<HTMLDivElement>(null)
  const personalize = !start && Boolean(source.name || source.experience.length || source.summary)
  const choices = templates.filter(
    (t) =>
      (category === 'All' || designs[t].groups.includes(category)) &&
      (t + ' ' + designs[t].forWhom + ' ' + designs[t].groups.join(' '))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const draft = (t: Template) =>
    t === source.template ? source : applyChange(source, { field: 'template', value: t })
  useEffect(() => {
    if (!personalize) return
    const controller = new AbortController()
    const signal = controller.signal
    setError('')
    setProof(undefined)
    async function render() {
      const res = await fetch('/api/preview', {
        signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft(selection)),
      })
      if (!res.ok) throw new Error('Unable to preview. Please try again.')
      const layout: Layout = JSON.parse(decodeURIComponent(res.headers.get('X-Studio-Layout')!))
      const { task, pdf } = await loadPdf(await res.arrayBuffer())
      try {
        const page = await pdf.getPage(1)
        const canvas = document.createElement('canvas')
        const viewport = page.getViewport({ scale: 1.45 })
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvas, viewport }).promise
        if (!signal.aborted) setProof({ canvas, layout, template: selection })
      } finally {
        await task.destroy()
      }
    }
    const timer = setTimeout(
      () =>
        render().catch(() => {
          if (!signal.aborted) setError('Preview failed. Try another layout or retry shortly.')
        }),
      130,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [selection, source, personalize])
  useEffect(() => {
    if (holder.current && proof) holder.current.replaceChildren(proof.canvas)
  }, [proof])
  const active = designs[selection]
  return (
    <div className="gallery">
      <div className="catalog">
        <div className="find">
          <Search />
          <input
            aria-label="Search templates"
            placeholder="Search role or layout"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="filters">
          {categories.map((c) => (
            <button key={c} aria-pressed={category === c} onClick={() => filter(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="tiles">
          {choices.map((t) => (
            <button
              key={t}
              className="tile"
              aria-label={t + ' · ' + designs[t].forWhom}
              aria-pressed={selection === t}
              onClick={() => pick(t)}
            >
              <span className={'tint ' + designs[t].accent}>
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
            <p>{error}</p>
          ) : proof?.template === selection ? (
            <div ref={holder} aria-label="First page of your draft" />
          ) : (
            <LoaderCircle className="spin" />
          )}
        </div>
        <div className="choice-summary">
          <div>
            <h3>{selection}</h3>
            <small>
              {personalize
                ? proof?.template === selection
                  ? 'Your preview · ' +
                    proof.layout.pages +
                    ' ' +
                    (proof.layout.pages === 1 ? 'page' : 'pages')
                  : 'Rendering…'
                : 'Sample preview'}{' '}
              · {labels[selection === source.template && source.lead ? source.lead : active.order[0]]}{' '}
              first
            </small>
          </div>
          <button
            className="primary"
            disabled={
              busy ||
              (personalize && (!proof || proof.template !== selection || proof.layout.pages > 12))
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
  busy,
  create,
  browse,
}: {
  initial?: Template
  busy: boolean
  create: (title: string, r: Resume) => void
  browse: () => void
}) {
  const [role, setRole] = useState('')
  const [name, setName] = useState('')
  const [early, setEarly] = useState(true)
  const suggested = initial ?? recommend(role, early)
  return (
    <form
      className="start-form"
      onSubmit={(e) => {
        e.preventDefault()
        create(role.trim() || 'My résumé', {
          ...blank(),
          name: name.trim(),
          role: role.trim(),
          template: suggested,
          earlyCareer: early,
        })
      }}
    >
      <p>Start with what you know. You can skip details and add them later.</p>
      <label>
        Your name
        <input
          maxLength={120}
          placeholder="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Target role
        <input
          maxLength={72}
          placeholder="e.g. Graphic designer"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        />
      </label>
      <div className="stage">
        {['Student or fresher', 'Experienced'].map((s, i) => (
          <button
            key={s}
            type="button"
            aria-pressed={early === (i === 0)}
            onClick={() => setEarly(i === 0)}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="suggested">
        <img src={thumbnail(suggested)} alt="" />
        <div>
          <small>{initial ? 'Your choice' : 'Suggested template'}</small>
          <b>{suggested}</b>
        </div>
        <span className="grow" />
        <button type="button" onClick={browse}>
          Change
        </button>
      </div>
      <button className="primary" disabled={busy}>
        Create résumé <ArrowRight />
      </button>
    </form>
  )
}

export function Guide({
  r,
  save,
  finish,
  busy,
}: {
  r: Resume
  save: (next: Resume) => Promise<boolean>
  finish: () => void
  busy: boolean
}) {
  const [skips, skip] = useState<string[]>([])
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
        <button className="primary" onClick={finish}>
          Return to chat
        </button>
      </div>
    )
  return (
    <form
      className="guide"
      key={item.id}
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
        const next = item.save(answers)
        if ((await save(next)) && questions(next).some((q) => q.id === item.id))
          skip((prev) => [...prev, item.id])
      }}
    >
      <div className="guide-title">
        <Mark size={23} />
        Profile guide <span className="grow" />
        <button type="button" onClick={finish}>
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
        Answers are saved directly to this project. You can restore earlier versions from History.
      </small>
    </form>
  )
}
