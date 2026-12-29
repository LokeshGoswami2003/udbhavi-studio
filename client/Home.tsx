import { preferences } from './storage.ts'
import { isPostingOnly, jobTitle } from '../shared/job.ts'
import { useRef, useState } from 'react'
import {
  ArrowRight, BriefcaseBusiness, Check, ChevronRight, CloudUpload, Ellipsis, FileText, LayoutTemplate,
  LoaderCircle, MessageCircle, NotebookPen, Plus, Search, Upload, UserRound, X,
} from 'lucide-react'
import { demoEdit, sample, type ProjectSummary, type Session } from '../shared/resume.ts'
import { Mark } from './components.tsx'

type StartActions = {
  notes?: () => void
  upload: () => void
  scratch: () => void
  busy: boolean
}

function Wordmark() {
  return <div className="brand" translate="no"><Mark size={32} /><span>Udbhavi</span></div>
}

export function Loading({ error, retry }: { error: string; retry: () => void }) {
  return <div className="boot">
    <Wordmark />
    {error ? <div role="alert">
      <h1>We couldn’t open Studio</h1>
      <p>{error}</p>
      <button className="primary" onClick={retry}>Retry</button>
    </div> : <div role="status"><LoaderCircle className="spin" /> Opening your résumés…</div>}
  </div>
}

// Use the exact example shown in the editor. The switch is entirely local.
function Example({ kimi }: { kimi: boolean }) {
  const [edited, change] = useState(true)
  const summary = demoEdit.change!.value
  const firstSentence = summary.indexOf('. ') + 2
  return <div className="example-desk" aria-label="Example résumé">
    <div className="example-switch" role="group" aria-label="Compare the sample summary">
      <button aria-pressed={!edited} onClick={() => change(false)}>Original</button>
      <button aria-pressed={edited} onClick={() => change(true)}>Revised</button>
    </div>
    <div className="example-sheet">
      <strong>{sample.name}</strong>
      <p>{sample.role}</p>
      <div className="example-section">Summary</div>
      <div className="example-summary" aria-live="polite">
        {edited ? <>{summary.slice(0,firstSentence)}<mark>{summary.slice(firstSentence)}</mark></> : sample.summary}
      </div>
      <div className="example-section">Experience</div>
      <div className="example-role"><b>{sample.experience[0].title}</b><span>{sample.experience[0].dates}</span></div>
      <i>{sample.experience[0].subtitle}</i>
    </div>
    <div className="example-feedback">
      <Mark size={24} />
      <div><b>{kimi ? 'Kimi' : 'Résumé coach'}</b>
        <p>{edited ? 'Now the reader can see what you built and how much time it saved.' : 'You mention design systems. Could we show the impact of the one you built at Forma?'}</p>
      </div>
    </div>
  </div>
}

export function Welcome({ notes, upload, scratch, sample: explore, login, browse, busy, begin, paste }: StartActions & {
  begin: (text: string, job?: string) => void
  paste: (text: string) => void
  sample: () => void
  login: () => void
  browse: () => void
}) {
  const [message, type] = useState('')
  const [job, setJob] = useState('')
  const [attach, setAttach] = useState(false)
  const [goal, setGoal] = useState<string>()
  const input = useRef<HTMLTextAreaElement>(null)
  const help = (role = '') => {
    setGoal(role)
    type('')
    input.current?.focus()
  }
  function proceed() {
    const text = message.trim()
    if (!text) return
    if (isPostingOnly(text)) {
      if (text.length > 12000) return
      setJob(text)
      setAttach(false)
      return help()
    }
    if (job) return begin(text, attach ? job : undefined)
    if (goal === undefined && /\b(?:not sure|unsure|don['’]?t know|no idea|where (?:do I|to) start|help me (?:make|write|start|build))\b/i.test(text) &&
        !/[@\n]|\b(?:worked|built|helped|volunteered|created|made|managed|studied|designed)\b/i.test(text)) return help()
    if (/\n\s*(?:(?:professional|work|technical) )?(?:experience|employment|education|skills|projects)\s*:?\s*\n/i.test(text))
      return paste(text)
    if (goal === undefined && (text.split(/\s+/).length < 9 && !/[@\n]|\b(?:worked|built|helped|volunteered|created|made|managed|studied|designed)\b/i.test(text))) {
      return help(/\b(?:not sure|unsure|don['’]?t know|no idea|help me)\b/i.test(text) ? '' : text)
    }
    begin([goal, text].filter(Boolean).join('\n'))
  }
  return (
    <div className="welcome landing">
      <div className="home-bar">
        <Wordmark />
        <span className="grow" />
        <button className="try-example" disabled={busy} onClick={explore}>Explore sample</button>
        <button className="outline" disabled={busy} onClick={login}>Sign in</button>
      </div>
      <div className="landing-grid">
        <div className="landing-copy">
          <h1>Let’s build your résumé.</h1>
          {notes ? <>
            <p aria-live="polite">{job ? 'What’s one thing you’ve done that relates to this job? Work, class or volunteering all count.' : goal === undefined
              ? 'What are you applying for? Paste your experience or attach a résumé.'
              : 'What’s one thing you’ve done at work, in class or as a volunteer? A sentence is enough.'}</p>
            <div className="first-message">
              {goal !== undefined && <button className="goal-back" onClick={() => { type(message || job || goal); setGoal(undefined); setJob(''); setAttach(false) }}>
                <span>{job ? jobTitle(job) : goal || 'Still exploring'}</span><X size={14} />
              </button>}
              <textarea ref={input} aria-label="Your experience or goal" rows={3} maxLength={24000 - (goal?.length ?? 0) - 1}
                disabled={busy} placeholder={goal === undefined ? 'I’m looking for my first job…' : 'I helped…'}
                value={message} onChange={e => type(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia('(pointer: coarse)').matches) {
                    e.preventDefault()
                    proceed()
                  }
                }} />
              <div>
                <button className="quiet" onClick={upload} disabled={busy}><CloudUpload />Import a résumé</button>
                <button className="primary" aria-label="Continue with my notes" onClick={proceed} disabled={busy || !message.trim()}><ArrowRight /></button>
              </div>
            </div>
            {isPostingOnly(message) && message.length > 12000 && <small role="alert">Shorten the job posting to 12,000 characters to continue.</small>}
            {job && <label className="image-choice"><input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} />Attach this job to my saved chat so Kimi can compare it with my experience.</label>}
            {goal === undefined && <button className="quiet first-help" disabled={busy} onClick={() => help(message.trim())}>Help me get started</button>}
          </> : <>
          <p>Bring a draft or start with a few questions. See your changes on the page as you go.</p>
          <button className="drop-start" onClick={upload} disabled={busy}>
            <CloudUpload />
            <span><b>Import a résumé</b><small>Choose a file or drop it here</small></span>
            <ArrowRight />
          </button>
          </>}
          <div className="file-hint">PDF, Word, text or a Studio backup · Up to 5 MB</div>
          <div className={'start-alternatives' + (notes ? ' secondary-start' : '')}>
            <button onClick={scratch} disabled={busy}><MessageCircle />Start from scratch<ChevronRight /></button>
            <button className="optional-template" onClick={browse} disabled={busy}><LayoutTemplate />Browse templates<ChevronRight /></button>
          </div>
          <p className="file-privacy">Your file opens on this device. Studio receives the details you preview or save.{notes && ' You decide when to share your notes with Kimi, your AI résumé coach.'}</p>
        </div>
        <Example kimi={!!notes} />
      </div>
    </div>
  )
}

function when(time?: number) {
  if (!time) return ''
  const date = new Date(time)
  const today = new Date()
  return date.toDateString() === today.toDateString()
    ? 'Today, ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(date.getFullYear() !== today.getFullYear() && { year: 'numeric' }) })
}

// A dashboard visit should never fetch full project records or start a PDF job.
// Only keep a downscaled first page for saved versions seen in this tab.
const thumbnails = new Map<string, { version: number; src: string }>()
export function clearThumbnails() { thumbnails.clear() }

export function rememberThumbnail(id: string, version: number, canvas: HTMLCanvasElement) {
  if (thumbnails.get(id)?.version === version) return
  const small = document.createElement('canvas')
  small.width = 114
  small.height = Math.round(114 * canvas.height / canvas.width)
  const ctx = small.getContext('2d')
  if (!ctx) return
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvas, 0, 0, small.width, small.height)
  if (thumbnails.size >= 30) thumbnails.delete(thumbnails.keys().next().value!)
  thumbnails.set(id, { version, src: small.toDataURL() })
}

function MiniPage({ project }: { project: ProjectSummary }) {
  const cached = thumbnails.get(project.id)
  const preview = cached && cached.version === project.version ? cached.src : undefined
  const src = preview ?? (project.template && '/templates/' + project.template + '.png')
  return <span className="doc-symbol" aria-hidden="true">
    {src ? <img src={src} alt="" loading="lazy" title={preview ? 'Saved résumé' : 'Template sample'} /> : <FileText />}
  </span>
}

export function ProjectList({ projects, open, current, busy, manage, review, jobCopy, compact = false }: {
  projects: ProjectSummary[]
  open: (id: string) => void
  current?: string
  manage?: (id: string) => void
  review?: (id: string) => void
  busy: boolean
  jobCopy?: (id: string) => void
  compact?: boolean
}) {
  const [query, search] = useState('')
  const [sort, setSort] = useState(() => !compact && preferences.getItem('studio:sort') === 'name' ? 'name' : 'recent')
  const [onlyJobs, setOnlyJobs] = useState(() => !compact && preferences.getItem('studio:jobs') === 'on')
  const hasCopies = !compact && projects.some(p => p.jobCopy)
  const searchBox = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
  const filter = normalize(query.trim()).split(/\s+/)
  const matches = projects.filter(p => {
    if (hasCopies && onlyJobs && !p.jobCopy) return false
    const text = normalize([p.title, p.role].join(' '))
    return filter.every(term => text.includes(term))
  })
  function clearSearch() {
    search('')
    searchBox.current?.focus()
  }
  if (sort === 'name') matches.sort((a,b) => a.title.localeCompare(b.title,undefined,{numeric:true}))
  return <div className={'project-list' + (compact ? ' is-compact' : '')}>
    <div className="library-tools">
      {!compact && <h2>All résumés <span>{projects.length}</span></h2>}
      <div className="library-filter">
        <Search />
        <input ref={searchBox} type="search" aria-label="Search résumés" autoComplete="off"
          placeholder="Search résumés…" value={query} onChange={e=>search(e.target.value)}
          onKeyDown={e => {
            if (busy || e.nativeEvent.isComposing) return
            if (e.key === 'Escape' && query) {
              e.preventDefault()
              clearSearch()
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const rows = results.current?.querySelectorAll<HTMLButtonElement>('.library-row')
              rows?.[e.key === 'ArrowDown' ? 0 : rows.length - 1]?.focus()
            } else if (e.key === 'Enter' && matches.length === 1) {
              e.preventDefault()
              open(matches[0].id)
            }
          }} />
        {!!query && <button aria-label="Clear search" onClick={clearSearch}><X /></button>}
      </div>
      {hasCopies && <button className="filter-jobs" aria-pressed={onlyJobs} onClick={() => {
        preferences.setItem('studio:jobs', onlyJobs ? 'off' : 'on')
        setOnlyJobs(!onlyJobs)
      }}>Job copies</button>}
      {!compact && <select aria-label="Sort résumés" value={sort} onChange={e=>{
        preferences.setItem('studio:sort', e.target.value)
        setSort(e.target.value)
      }}>
        <option value="recent">Recent</option><option value="name">Name A–Z</option>
      </select>}
    </div>
    <div ref={results} className="library-rows" onKeyDown={e => {
      if (!(e.target instanceof HTMLButtonElement) || !e.target.matches('.library-row')) return
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.library-row'))
      const index = rows.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)
      if (index < 0) searchBox.current?.focus()
      else rows[index]?.focus()
    }}>
      {matches.map(p => <div className="library-line" key={p.id}><button
        className="library-row"
        aria-labelledby={'resume-title-' + p.id}
        aria-describedby={'resume-detail-' + p.id}
        aria-current={current === p.id ? 'true' : undefined}
        disabled={busy}
        onClick={() => open(p.id)}
      >
        {compact ? <span className="doc-symbol"><FileText /></span> :
          <MiniPage key={p.id + ':' + p.version} project={p} />}
        <span className="library-name"><b id={'resume-title-' + p.id}>{p.title}</b>
          <small id={'resume-detail-' + p.id}>{p.jobCopy && <span className="job-label">Job copy</span>}{p.sample && p.version === 1 ? 'Sample résumé' : p.role && p.role !== p.title ? p.role : p.version === 1 ? 'First draft' : 'Saved résumé'}</small>
        </span>
        {!compact && p.chats !== undefined && <span className="library-chats">{p.chats} {p.chats === 1 ? 'chat' : 'chats'}</span>}
        {p.updated && <time dateTime={new Date(p.updated).toISOString()}>{when(p.updated)}</time>}
        {current === p.id ? <Check aria-label="Current résumé"/> : !manage && <ChevronRight />}
      </button>
      {review && p.reviewThread && !(p.sample && p.version === 1) &&
        <button className="review-link" aria-label={'Review suggestion for ' + p.title} disabled={busy}
          onClick={() => review(p.id)}>Review</button>}
      {jobCopy && !p.sample && <button className="icon row-copy" disabled={busy} aria-label={'Make a job copy of ' + p.title} title={'Make a job copy of ' + p.title} onClick={() => jobCopy(p.id)}><BriefcaseBusiness /></button>}
      {manage && <button className="icon row-options" disabled={busy} aria-label={'Manage ' + p.title} title="Manage résumé" onClick={()=>manage(p.id)}><Ellipsis /></button>}
      </div>)}
      {!matches.length && <div className="no-results" role="status"><Search />No résumés match your search.<button className="quiet" onClick={clearSearch}>Clear search</button></div>}
    </div>
  </div>
}

export function Dashboard({ session, current, account, open, scratch, upload, notes, busy, manage, review, jobCopy }: StartActions & {
  session: Session
  current: ProjectSummary
  account: () => void
  open: (id: string) => void
  manage: (id: string) => void
  review: (id: string) => void
  jobCopy?: (id: string) => void
}) {
  const example = !!current.sample && current.version === 1
  const awaitingReview = !example && current.reviewThread
  const first = example && session.projects.length === 1
  return <div className="library">
    <div className="home-bar">
      <Wordmark />
      <span className="grow" />
      {!session.account && <button className="quiet guest-save" disabled={busy} onClick={account}>Keep my work</button>}
      <button className="avatar" aria-label="Account" title="Account" onClick={account} disabled={busy}>
        {session.account ? session.account.name.slice(0,1).toUpperCase() : <UserRound />}
      </button>
    </div>
    <div className="library-content">
      <div className="library-heading">
        <h1>Your résumés</h1>
        <div>
          <button className="outline" onClick={upload} disabled={busy}><Upload />Import</button>
          <button className="primary" onClick={scratch} disabled={busy}><Plus />New résumé</button>
        </div>
      </div>
      <div className="library-feature">
        <div className="continue-block">
          <span>{awaitingReview ? 'One suggestion is waiting for you' : first ? 'Try the sample' : 'Pick up where you left off'}</span>
          <h2>{current.title}</h2>
          <p>{example ? 'Explore a suggested edit and compare both versions.' : current.role && current.role !== current.title ? current.role : 'Last updated ' + when(current.updated)}</p>
          <button disabled={busy} onClick={()=>(awaitingReview ? review : open)(current.id)}>{awaitingReview ? 'Review suggestion' : example ? 'Explore sample' : 'Continue editing'}<ArrowRight /></button>
          <div className="page-art" aria-hidden="true"><Mark size={24}/><i/><i/><i/><i/><i/><i/><i/></div>
        </div>
        <div className="library-actions">
          <h2>{first ? 'Get started' : 'Quick actions'}</h2>
          {notes && <button onClick={notes} disabled={busy}><NotebookPen />Start from rough notes<ChevronRight /></button>}
          {jobCopy && !example && <button onClick={() => jobCopy(current.id)} disabled={busy}><BriefcaseBusiness />Make a copy for a job<ChevronRight /></button>}
          {first ? <button onClick={scratch} disabled={busy}><MessageCircle />Start from scratch<ChevronRight /></button>
            : <button onClick={()=>manage(current.id)} disabled={busy}><Ellipsis />Manage this résumé<ChevronRight /></button>}
        </div>
      </div>
      {!first && <ProjectList projects={session.projects} open={open} busy={busy} manage={manage} review={review} jobCopy={jobCopy}/>}
      {first && <p className="empty-library">Your first résumé will appear here. Start a new résumé or drop a file anywhere on this page.</p>}
      {!session.account && <p className="guest-copy">You can access your work in this browser for seven days. <button onClick={account}>Save it to an account</button></p>}
    </div>
  </div>
}
