import { useState, useEffect, useCallback, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  FolderClosed,
  Plus,
  FileDown,
  History,
  UserRound,
  ChevronDown,
  CloudCheck,
  MessageCircle,
  SquarePen,
  MessagesSquare,
  PenLine,
  FileText,
  Upload,
  Check,
  ChevronRight,
  Copy,
  Trash2,
  PanelRight,
  Download,
  LogOut,
  LoaderCircle,
  ArrowLeft,
} from 'lucide-react'
import { api, download, extract } from './io.ts'
import { Preview } from './Preview.tsx'
import { Chat, Dialog, Mark, ResumeFields } from './components.tsx'
import {
  blank,
  schema,
  templates,
  type Resume,
  type Session,
  type Project,
  type Version,
} from '../shared/resume.ts'
import './style.css'

const titles = {
  projects: 'Projects',
  create: 'New project',
  rename: 'Rename project',
  import: 'Import résumé',
  remove: 'Delete project?',
  history: 'Version history',
  threads: 'Chats',
  templates: 'Choose a template',
  spacing: 'Page spacing',
  account: 'Account',
  signup: 'Create an account',
  login: 'Sign in',
  model: 'Editing mode',
}
type Modal = keyof typeof titles
type View = 'chat' | 'edit' | 'preview'
function App() {
  const [session, setSession] = useState<Session>()
  const [project, setProject] = useState<Project>()
  const [threadId, setThread] = useState('')
  const [modal, setModal] = useState<Modal>()
  const [view, setView] = useState<View>('chat')
  const [expanded, expand] = useState(false)
  const [draft, setDraft] = useState<Resume>()
  const [pdf, setPDF] = useState<Blob | null>(null)
  const [pages, setPages] = useState(0)
  const [ai, setAI] = useState(false)
  const [history, setHistory] = useState<Version[]>([])
  const [title, setTitle] = useState('')
  const [imported, setImported] = useState<Resume>()
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const initial = useRef(false)
  const working = useRef(false)
  const ready = useCallback((blob: Blob | null, count: number) => {
    setPDF(blob)
    setPages(count)
  }, [])
  const r = draft ?? project?.resume
  const dirty = !!draft
  const path = '/projects/' + project?.id
  function close() {
    setError('')
    setModal(undefined)
  }
  function open(m: Modal) {
    if (dirty && ['projects', 'history', 'templates', 'spacing', 'import', 'account'].includes(m)) {
      setError('Save or cancel your edits first.')
      return
    }
    setError('')
    setTitle(m === 'rename' ? (project?.title ?? '') : '')
    setModal(m)
  }
  function choose(p: Project) {
    setProject(p)
    setThread(p.threads[0].id)
    setDraft(undefined)
    setView('chat')
    expand(false)
    localStorage.setItem('studio:last', p.id)
    close()
  }
  async function run(fn: () => Promise<void>) {
    if (working.current) return false
    working.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to complete this action.')
      return false
    } finally {
      setBusy(false)
      working.current = false
    }
  }
  async function load() {
    const s = await api<Session>('/session')
    const id =
      s.projects.find((p) => p.id === localStorage.getItem('studio:last'))?.id ?? s.projects[0]?.id
    const p = await api<Project>('/projects/' + id)
    setAI(false)
    setSession(s)
    choose(p)
  }
  useEffect(() => {
    if (!initial.current) {
      initial.current = true
      void run(load)
    }
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const action = (data: object) =>
    run(async () => {
      const updated = await api<Project>(path, { version: project!.version, ...data })
      if (updated.version === project?.version) updated.resume = project.resume
      setProject(updated)
      setDraft(undefined)
      if ('type' in data && data.type === 'thread') {
        setThread(updated.threads[0].id)
        setView('chat')
      }
      if ('type' in data && data.type === 'rename') setSession(await api<Session>('/session'))
      close()
    })
  const create = (name: string, resume?: Resume) =>
    run(async () => {
      const p = await api<Project>('/projects', { title: name, resume })
      setSession(await api<Session>('/session'))
      choose(p)
      if (!resume) setView('edit')
    })
  function importDraft(f: File) {
    void run(async () => {
      const result = await extract(f)
      open('import')
      setSource(result.source)
      setImported(result.resume)
      setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 72))
    })
  }
  const upload = () => file.current?.click()
  function save() {
    if (!schema.safeParse(draft).success) {
      setError('Check the field lengths. Titles and dates can have up to 240 characters.')
      return
    }
    void action({ type: 'save', resume: draft })
  }
  if (!project || !session || !r)
    return (
      <div className="loading">
        {error ? (
          <>
            <span role="alert">{error}</span>
            <button onClick={() => run(load)}>Retry</button>
          </>
        ) : (
          <Mark size={48} />
        )}
      </div>
    )
  const thread = project.threads.find((t) => t.id === threadId) ?? project.threads[0]
  const account = session.account
  const errorBox = error && (
    <div role="alert" onClick={() => setError('')}>
      {error}
    </div>
  )
  const nameInput = (
    <label>
      Project name
      <input
        value={title}
        maxLength={72}
        required
        placeholder="e.g. UX Researcher"
        onChange={(e) => setTitle(e.target.value)}
      />
    </label>
  )
  const projectMenu = (
    <>
      <div className="row">
        <button className="primary" onClick={() => open('create')}>
          <Plus />
          New project
        </button>
        <button className="outline" onClick={upload}>
          <Upload />
          Import
        </button>
      </div>
      <div className="list">
        {session.projects.map((p) => (
          <button
            className="item"
            key={p.id}
            onClick={() => run(async () => choose(await api<Project>('/projects/' + p.id)))}
          >
            <FileText />
            <b>{p.title}</b>
            {project.id === p.id && <Check />}
          </button>
        ))}
      </div>
      <h3>Current project</h3>
      <button className="item" onClick={() => open('rename')}>
        <PenLine />
        Rename
      </button>
      <button
        className="item"
        onClick={() => create((project.title + ' copy').slice(0, 72), project.resume)}
      >
        <Copy />
        Duplicate as a new project
      </button>
      <button
        className="item"
        onClick={() =>
          download(
            new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }),
            project.title + '.json',
          )
        }
      >
        <FileDown />
        Download résumé data (.json)
      </button>
      {session.projects.length > 1 && (
        <button className="item danger" onClick={() => open('remove')}>
          <Trash2 />
          Delete this project
        </button>
      )}
    </>
  )
  return (
    <main className={(expanded ? 'expanded ' : '') + 'view-' + view}>
      <input
        type="file"
        hidden
        accept=".txt,.docx,.pdf,.json"
        ref={file}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) importDraft(f)
          e.target.value = ''
        }}
      />
      <header>
        <div className="brand">
          <Mark size={32} />
          <span>Udbhavi</span>
        </div>
        <i className="divider" />
        <button className="project" onClick={() => open('projects')} title="Projects">
          <FolderClosed />
          <span>{project.title}</span>
          <ChevronDown size={15} />
        </button>
        <span className="grow" />
        <span className="saved">
          {!dirty && <CloudCheck />}
          {dirty ? 'Unsaved edits' : busy ? 'Working…' : account ? 'Saved' : 'Guest draft'}
        </span>
        <button
          title="Version history"
          className="icon"
          onClick={() => {
            if (dirty) return open('history')
            void run(async () => {
              setHistory(await api<Version[]>(path + '/history'))
              open('history')
            })
          }}
        >
          <History />
        </button>
        <button
          title="Export PDF"
          disabled={!pdf}
          className="primary export"
          onClick={() => pdf && download(pdf, (r.name || project.title) + ' - Resume.pdf')}
        >
          <Download />
          <span>Export PDF</span>
        </button>
        <button className="avatar" title="Account" onClick={() => open('account')}>
          {account ? account.name.slice(0, 1).toUpperCase() : <UserRound />}
        </button>
      </header>
      {!modal && errorBox}
      <div className="workspace">
        <aside>
          <nav>
            <button
              className={view === 'chat' ? 'active' : ''}
              onClick={() => (dirty ? setError('Save or cancel your edits first.') : setView('chat'))}
            >
              <MessageCircle />
              Chat
            </button>
            <button className={view === 'edit' ? 'active' : ''} onClick={() => setView('edit')}>
              <PenLine />
              Edit
            </button>
            <button className="mobile" onClick={() => setView('preview')}>
              <PanelRight />
              Preview
            </button>
            <span className="grow" />
            {view === 'chat' && (
              <>
                <button className="icon" title="All chats" onClick={() => open('threads')}>
                  <MessagesSquare />
                </button>
                <button
                  className="icon"
                  title="New chat"
                  disabled={busy}
                  onClick={() => action({ type: 'thread' })}
                >
                  <SquarePen />
                </button>
              </>
            )}
          </nav>
          {view === 'edit' ? (
            <>
              <div className="edit-scroll">
                <ResumeFields value={r} onChange={setDraft} />
              </div>
              <div className="edit-footer">
                <button
                  className="quiet"
                  onClick={() => {
                    setDraft(undefined)
                    setView('chat')
                    setError('')
                  }}
                >
                  Cancel
                </button>
                <button className="primary" disabled={!dirty || busy} onClick={save}>
                  Save changes
                </button>
              </div>
            </>
          ) : (
            <Chat
              key={thread.id}
              thread={thread}
              pages={pages}
              ready={!!pdf}
              ai={ai}
              busy={busy}
              provider={() => open('model')}
              upload={upload}
              action={action}
            />
          )}
        </aside>
        <button className="mobile back" onClick={() => setView(dirty ? 'edit' : 'chat')}>
          <ArrowLeft />
          Editor
        </button>
        <Preview
          resume={r}
          expanded={expanded}
          expand={() => expand(!expanded)}
          template={() => open('templates')}
          spacing={() => open('spacing')}
          ready={ready}
        />
      </div>
      {modal && (
        <Dialog title={titles[modal]} wide={modal === 'import'} close={close}>
          {modal === 'projects' && projectMenu}
          {modal === 'remove' && (
            <>
              <p>Delete “{project.title}” and all of its chats and versions? This cannot be undone.</p>
              <button
                className="outline danger"
                onClick={() =>
                  run(async () => {
                    await api(path, {}, 'DELETE')
                    await load()
                  })
                }
              >
                Delete permanently
              </button>
            </>
          )}
          {(modal === 'create' || modal === 'rename') && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (modal === 'create') void create(title)
                else void action({ type: 'rename', title })
              }}
            >
              {nameInput}
              <button className="primary" disabled={busy || !title.trim()}>
                {modal === 'create' ? 'Create blank résumé' : 'Save name'}
              </button>
            </form>
          )}
          {modal === 'import' && imported && (
            <>
              <p>
                Check the fields before creating a project. Only the fields you save go to the server.
                Dates, links and section breaks may need correction.
              </p>
              {nameInput}
              <div className="review">
                {source && (
                  <div>
                    <h3>Extracted text</h3>
                    <pre>{source}</pre>
                  </div>
                )}
                <ResumeFields value={imported} onChange={setImported} />
              </div>
              {!schema.safeParse(imported).success && (
                <p>Some fields are too long. Split long entries or shorten them before saving.</p>
              )}
              <button
                disabled={busy || !title.trim() || !schema.safeParse(imported).success}
                className="primary"
                onClick={() => create(title, imported)}
              >
                Create project
              </button>
            </>
          )}
          {modal === 'threads' && (
            <>
              <button className="primary" onClick={() => action({ type: 'thread' })}>
                <Plus />
                New chat
              </button>
              <p>Each chat edits the same project. Duplicate a project to tailor a separate copy.</p>
              {project.threads.map((t) => (
                <button
                  className="item"
                  key={t.id}
                  onClick={() => {
                    setThread(t.id)
                    close()
                  }}
                >
                  <MessageCircle />
                  <b>{t.title}</b>
                  {thread.id === t.id && <Check />}
                </button>
              ))}
            </>
          )}
          {modal === 'history' && (
            <>
              <p>Restoring creates a new version. Existing versions stay available.</p>
              {history.map((v) => (
                <div key={v.version} className="item">
                  <div className="grow">
                    <b>
                      v{v.version} · {v.reason}
                    </b>
                    <small>{new Date(v.created).toLocaleString()}</small>
                  </div>
                  {v.version === project.version ? (
                    <small>Current</small>
                  ) : (
                    <button
                      className="outline"
                      disabled={busy}
                      onClick={() => action({ type: 'restore', target: v.version })}
                    >
                      Restore
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          {modal === 'templates' &&
            templates.map((t, i) => (
              <button
                key={t}
                className={'item template-choice t' + i}
                onClick={() =>
                  t === r.template ? close() : action({ type: 'save', resume: { ...r, template: t } })
                }
              >
                <span>Aa</span>
                <b>
                  {t}
                  <small>
                    {
                      [
                        'Serif name and evergreen accents',
                        'Sans serif and a blue accent',
                        'Centered header and serif type',
                      ][i]
                    }
                  </small>
                </b>
                {t === r.template && <Check />}
              </button>
            ))}
          {modal === 'spacing' &&
            [false, true].map((c) => (
              <button
                key={String(c)}
                className="item"
                onClick={() =>
                  c === r.compact ? close() : action({ type: 'save', resume: { ...r, compact: c } })
                }
              >
                <b>{c ? 'Compact' : 'Regular'}</b>
                {r.compact === c && <Check />}
              </button>
            ))}
          {modal === 'model' && (
            <>
              <button
                className="item"
                onClick={() => {
                  setAI(false)
                  close()
                }}
              >
                <b>
                  Local editor<small>Rule-based commands. No AI calls.</small>
                </b>
                {!ai && <Check />}
              </button>
              <button
                className="item"
                disabled={!account || !session.bedrock}
                onClick={() => {
                  setAI(true)
                  close()
                }}
              >
                <b>
                  Kimi K3.1 · Amazon Bedrock
                  <small>
                    {!session.bedrock
                      ? 'Disabled on this server.'
                      : !account
                        ? 'Sign in to enable AI.'
                        : 'Each request bills the server’s AWS account. Sends résumé sections, your prompt and six recent messages to Amazon Bedrock. Review every claim.'}
                  </small>
                </b>
                {ai && <Check />}
              </button>
              <p>
                Local edits include “Set skills to …”, “Shorten my summary”, “Use Modern” and “Check
                layout”.
              </p>
            </>
          )}
          {modal === 'account' &&
            (account ? (
              <>
                <h3>{account.name}</h3>
                <p>{account.email}</p>
                <button
                  className="outline"
                  onClick={() =>
                    run(async () => {
                      await api('/account/logout', {})
                      await load()
                    })
                  }
                >
                  <LogOut />
                  Sign out
                </button>
              </>
            ) : (
              <>
                <p>
                  Guest projects are saved on this server and tied to a seven-day browser session. Create
                  an account to keep them. Signing in to an existing account leaves this guest workspace
                  behind.
                </p>
                <div className="row">
                  <button className="primary" onClick={() => open('signup')}>
                    Create account
                  </button>
                  <button className="outline" onClick={() => open('login')}>
                    Sign in
                  </button>
                </div>
              </>
            ))}
          {(modal === 'login' || modal === 'signup') && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = Object.fromEntries(new FormData(e.currentTarget))
                void run(async () => {
                  await api('/account/' + modal, data)
                  await load()
                })
              }}
            >
              {modal === 'signup' && (
                <label>
                  Display name
                  <input name="name" required maxLength={72} autoComplete="name" />
                </label>
              )}
              <label>
                Email
                <input type="email" name="email" required autoComplete="email" />
              </label>
              <label>
                Password · 12 characters minimum
                <input
                  type="password"
                  name="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete={modal === 'login' ? 'current-password' : 'new-password'}
                />
              </label>
              <button className="primary" disabled={busy}>
                {busy ? <LoaderCircle className="spin" /> : titles[modal]}
                <ChevronRight />
              </button>
            </form>
          )}
          {errorBox}
        </Dialog>
      )}
    </main>
  )
}
createRoot(document.querySelector('#root')!).render(<App />)
