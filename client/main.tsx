import { preferences, tabStorage } from './storage.ts'
import { isPostingOnly, jobTitle } from '../shared/job.ts'
import { keepCorrections } from '../shared/importReview.ts'
import { ImportReview } from './ImportReview.tsx'
import { OriginalPdf } from './OriginalPdf.tsx'
import { DraftPreview, ReadingView } from './DocumentProof.tsx'
import { LinkPlacement } from './LinkPlacement.tsx'
import { useMemo, useState, useEffect, useCallback, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Ellipsis,
  FolderClosed,
  Plus,
  FileDown,
  FileCheck2,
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
  BriefcaseBusiness,
  ChevronRight,
  Copy,
  Trash2,
  PanelRight,
  Download,
  LogOut,
  LoaderCircle,
  ArrowLeft,
  Braces,
  WandSparkles,
  Undo2,
  X,
} from 'lucide-react'
import { api, download, extract, sendChat } from './io.ts'
import { clearAttempts, rememberAttempt } from './recovery.ts'
import { shortcutKey, fieldIssue, focusField } from './validation.ts'
import { chatFull, maxCoachingNote, maxThreads, type ChatControls } from '../shared/chat.ts'
import { Gallery, StartForm, Guide } from './Start.tsx'
import { clearThumbnails, rememberThumbnail, Dashboard, Loading, ProjectList, Welcome } from './Home.tsx'
import {
  questions,
  detailTarget,
  contentQuestion,
  longestBullet,
  replaceBullet,
} from '../shared/guide.ts'
import {
  accents,
  designs,
  faces,
  lineSpacings,
  sectionGaps,
  suggestedForNotes,
  type Template,
} from '../shared/templates.ts'
import { Source, Splitter, VersionComparison } from './Workbench.tsx'
import { Preview } from './Preview.tsx'
import { Chat, Dialog, DiscardDialog, Mark, ResumeFields, PasswordField } from './components.tsx'
import { ChatList, JobDescription } from './ChatExtras.tsx'
import {
  sectionOrder,
  sectionName,
  entryKeys,
  labels,
  blank,
  applyChange,
  withTemplate,
  automaticLayout,
  restoreTemplate,
  schema,
  structure,
  type Layout,
  type Resume,
  type Session,
  type Project,
  type Version,
} from '../shared/resume.ts'
import { PdfCheck, pdfCheckTitle } from './PdfCheck.tsx'
import './style.css'
import './start.css'
import './workbench.css'
import './home.css'
import './experience.css'

const titles = {
  notes: 'Start from rough notes',
  projects: 'Your résumés',
  export: 'Export résumé',
  manage: 'Manage résumé',
  jobCopy: 'Make a copy for a job',
  create: 'Start a résumé',
  browse: 'Browse templates',
  layout: 'Spacing & fit',
  ats: pdfCheckTitle,
  read: 'Résumé text',
  rename: 'Rename résumé',
  import: 'Import résumé',
  remove: 'Delete résumé?',
  history: 'Past versions',
  threads: 'Chats',
  templates: 'Choose a template',
  spacing: 'Résumé formatting',
  account: 'Account',
  signup: 'Create an account',
  login: 'Sign in',
  deleteAccount: 'Delete account?',
  chatSettings: 'Chat settings',
  target: 'Job description',
  coachingNote: 'My goal & tone',
}
type Modal = keyof typeof titles
type DraftResult = {
  resume: Resume
  text: string
  layout?: Layout
  onlyDesign?: boolean
  opening?: string
  checks?: string[]
}
type View = 'chat' | 'edit' | 'source'
type Screen = 'welcome' | 'home' | 'editor'

function route(screen: Screen, id: string, push = true) {
  const hash = screen === 'editor' ? '#resume/' + id : '#' + screen
  if (window.location.hash === hash) return
  if (push) window.history.pushState(null, '', hash)
  else window.history.replaceState(null, '', hash)
}

function pendingThread(p: Project) {
  return p.threads.find(t => t.messages.some(m => m.change && !m.status && m.base === p.version))
}

function CoachingPreferences({ note, save, busy }: {
  note: string
  save: (note: string) => void
  busy: boolean
}) {
  const [value, setValue] = useState(note)
  return <form className="coach-preferences" onSubmit={e => { e.preventDefault(); save(value.trim()) }}>
    <label>What are you aiming for? How should it sound?
      <textarea rows={4} maxLength={maxCoachingNote} value={value} disabled={busy}
        placeholder="I’m moving from teaching into customer success. Keep the tone warm and avoid jargon."
        aria-describedby="note-privacy" onChange={e => setValue(e.target.value)} />
    </label>
    <p id="note-privacy">Kimi uses this note to help with writing and layout in this chat. Leave out personal details. Starting over clears the note.</p>
    <div className="row">
      {note && <button type="button" className="quiet" disabled={busy} onClick={() => save('')}>Remove note</button>}
      <span className="grow" />
      <button className="primary" disabled={busy || !value.trim() || value.trim() === note}>Save note</button>
    </div>
  </form>
}

function rememberProject(s: Session, p: Project): Session {
  const prior = s.projects.find(item => item.id === p.id)
  const updated = {
    ...prior, id: p.id, title: p.title, role: p.resume.role, updated: Date.now(),
    template: p.resume.structure ? undefined : p.resume.template,
    version: p.version, chats: p.threads.length, jobCopy: p.jobCopy,
    reviewThread: pendingThread(p)?.id,
  }
  return { ...s, projects: [updated, ...s.projects.filter(item => item.id !== p.id)] }
}

function App() {
  const [session, setSession] = useState<Session>()
  const [project, setProject] = useState<Project>()
  const [currentId, setCurrentId] = useState('')
  const [threadId, setThread] = useState('')
  const chatDrafts = useRef(new Map<string, string>())
  const shortenAction = useRef<(text: string) => void>(null)
  const designAction = useRef<() => void>(null)
  const [discard, setDiscard] = useState<{ next: string; proceed: () => void }>()
  const [notice, setNotice] = useState<{ text: string }>()
  const notify = (text: string) => setNotice({ text })
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(undefined), 2800)
    return () => clearTimeout(timer)
  }, [notice])
  function protect(next: string, proceed: () => void) {
    if (dirty) setDiscard({ next, proceed })
    else proceed()
  }
  const [modal, setModal] = useState<Modal>()
  const [view, setView] = useState<View>('chat')
  const [hasDesignTool, setHasDesignTool] = useState(false)
  const [mobilePreview, displayPreview] = useState(false)
  const [phone, setPhone] = useState(() => matchMedia('(max-width: 760px)').matches)
  const [transferNeeded, setTransferNeeded] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [missing, setMissing] = useState(false)
  const [expanded, expand] = useState(false)
  const [draft, setDraft] = useState<Resume>()
  const [pdf, setPDF] = useState<Blob | null>(null)
  const [pages, setPages] = useState(0)
  const [screen, setScreen] = useState<Screen>('welcome')
  const welcome = screen === 'welcome'
  const home = screen === 'home'
  const [opening, setOpening] = useState('')
  const readingFile = useRef<AbortController | null>(null)
  const [originalPdf, setOriginalPdf] = useState<File>()
  const [viewOriginal, setViewOriginal] = useState(false)
  const [scanNote, setScanNote] = useState('')
  const [reading, setReading] = useState('')
  const [dragging, setDragging] = useState(false)
  const fileDepth = useRef(0)
  const [guiding, setGuiding] = useState(false)
  const [chosen, pick] = useState<Template>()
  const [report, setReport] = useState<Layout>()
  const ai = !!(session?.bedrock && session.account)
  const [visualReview, setVisualReview] = useState(() => {
    // An unreadable preference may contain an opt-out. A missing key is the normal default.
    const saved = preferences.getItem('studio:images')
    return saved !== undefined && saved !== 'off'
  })
  const [reviewFirst, setReviewFirst] = useState(
    () => preferences.getItem('studio:reviewFirst') === 'on',
  )
  const [sharedLimit, setSharedLimit] = useState(() => tabStorage.getItem('studio:limit') === 'shared')
  const [resetAt, setResetAt] = useState(() => Number(tabStorage.getItem('studio:resetAt')) || 0)
  const limited = resetAt > Date.now()
  const resetLabel = limited ? new Date(resetAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : ''
  useEffect(() => {
    if (resetAt) {
      tabStorage.setItem('studio:resetAt', String(resetAt))
      const timeout = setTimeout(() => setResetAt(0), Math.max(0, resetAt - Date.now()))
      return () => clearTimeout(timeout)
    }
    tabStorage.removeItem('studio:resetAt')
    tabStorage.removeItem('studio:limit')
    setSharedLimit(false)
  }, [resetAt])
  const allowImages = visualReview && session?.visualReview !== false
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === 'studio:images') setVisualReview(event.newValue !== 'off')
      if (event.key === 'studio:reviewFirst') setReviewFirst(event.newValue === 'on')
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const [walkthrough, startWalkthrough] = useState<{ thread: string; message?: string }>()
  const [chatSetup, setChatSetup] = useState<{ title: string; resume: Resume }>()
  const [draftAnswer, setDraftAnswer] = useState('')
  const draftRequest = useRef<AbortController | null>(null)
  const [original, showOriginal] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [quotes, setQuotes] = useState<
    Record<string, { text: string; version: number; proposal: number }>
  >({})
  function forgetChatDrafts(ids: string[]) {
    for (const id of ids) {
      chatDrafts.current.delete(id)
      rememberAttempt(id)
    }
    setQuotes((current) => {
      const next = { ...current }
      for (const id of ids) delete next[id]
      return next
    })
  }
  const [noteJob, setNoteJob] = useState('')
  const [welcomeAuth, setWelcomeAuth] = useState(false)
  const [busy, setBusy] = useState(false)
  const modalOpener = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (modal || !modalOpener.current || busy) return
    const target = modalOpener.current
    modalOpener.current = null
    if (target.isConnected) target.focus({preventScroll:true})
  }, [modal, busy])
  const [notes, setNotes] = useState('')
  // Only an explicit choice in this creation flow should constrain Kimi.
  const [designNotes, setDesignNotes] = useState(true)
  const [layoutOnly, setLayoutOnly] = useState(false)
  const [designImport, setDesignImport] = useState(false)
  const [noteSeed, setNoteSeed] = useState<Resume>()
  const [galleryReturn, setGalleryReturn] = useState<'create' | 'notes' | 'import'>('create')
  const importTemplate = useRef<Template | undefined>(undefined)
  const noteTemplate = noteSeed?.template ?? 'Editorial'
  const [authThen, afterAuth] = useState<'import' | 'notes' | 'create'>()
  const [previewDraft, showDraft] = useState(false)
  useEffect(() => {
    if (!modal) {
      setOriginalPdf(undefined)
      setInitialImport(undefined)
      setViewOriginal(false)
      setScanNote('')
    }
  }, [modal])
  const [editReview, setEditReview] = useState(false)
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 760px)')
    const reset = () => {
      setPhone(mobile.matches)
      setEditReview(false)
      displayPreview(false)
      expand(false)
    }
    mobile.addEventListener('change', reset)
    return () => mobile.removeEventListener('change', reset)
  }, [])
  const [browsing, setBrowsing] = useState<Template>()
  const [machine, setMachine] = useState<DraftResult>()
  const [initialImport, setInitialImport] = useState<Resume>()
  const [backup, setBackup] = useState<Resume>()
  const [importMode, setImportMode] = useState<'draft' | 'import'>('import')
  const [drafting, setDrafting] = useState(false)
  const [history, setHistory] = useState<Version[]>([])
  const [comparison, compareVersion] = useState<{ version: number; saved: Resume }>()
  const [title, setTitle] = useState('')
  const [imported, setImported] = useState<Resume>()
  const [links, setLinks] = useState<string[]>([])
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (error || conflict) setNotice(undefined)
  }, [error, conflict])

  const file = useRef<HTMLInputElement>(null)
  const initial = useRef(false)
  const working = useRef(false)
  const indexRefresh = useRef(0)
  const [staleIndex, setStaleIndex] = useState(false)
  const ready = useCallback((blob: Blob | null, count: number, layout?: Layout) => {
    setReport(layout)
    setPDF(blob)
    setPages(count)
  }, [])
  const dirty = !!draft || invalid
  const savedJSON = useMemo(() => {
    if (!project) return
    const saved = schema.safeParse(project.resume)
    if (saved.success) return JSON.stringify(saved.data)
  }, [project?.resume])
  function updateDraft(candidate: Resume) {
    // Schema parsing also normalizes key order when users edit raw JSON.
    // Invalid intermediate fields still belong to the unsaved draft.
    const parsed = schema.safeParse(candidate)
    const reverted = parsed.success && JSON.stringify(parsed.data) === savedJSON
    setDraft(reverted ? undefined : candidate)
    if (reverted) setError('')
  }
  const active = project?.threads.find((t) => t.id === threadId) ?? project?.threads[0]
  const pending = active?.messages.findLast((m) => m.change && !m.status && m.base === project?.version)
  const suggestion = useMemo(
    () => (pending?.change && project ? applyChange(project.resume, pending.change) : undefined),
    [project?.resume, pending],
  )
  const compare = !!suggestion && view === 'chat' && !guiding && !dirty
  const reviewing = compare && !original
  const r = draft ?? project?.resume
  const proof = reviewing ? suggestion : r
  useEffect(() => {
    showOriginal(false)
  }, [pending?.change?.value, threadId])
  const quote = quotes[threadId]
  const proposal = active && pending ? active.messages.indexOf(pending) : -1
  useEffect(() => {
    // Keep navigation and recovery scoped to this tab.
    if (project?.id && threadId) tabStorage.setItem('studio:chat:' + project.id, threadId)
  }, [project?.id, threadId])
  const path = '/projects/' + project?.id
  function close() {
    if (drafting) return
    compareVersion(undefined)
    setError('')
    afterAuth(undefined)
    setWelcomeAuth(false)
    setModal(undefined)
  }
  function open(m: Modal) {
    if (dirty && ['projects', 'manage', 'history', 'templates', 'spacing', 'import', 'account'].includes(m)) {
      setError('Save or cancel your edits first.')
      return
    }
    if (m === 'notes') {
      setNoteJob('')
      setNotes('')
      setNoteSeed(undefined)
      setDesignNotes(true)
    }
    if (m === 'create' || m === 'browse') {
      setGalleryReturn('create')
      setBrowsing(undefined)
      pick(undefined)
    }
    setError('')
    setTitle(m === 'rename' ? (project?.title ?? '') : '')
    setModal(m)
  }
  function choose(p: Project, destination: Screen = 'editor', push = true) {
    setMissing(false)
    setScreen(destination)
    route(destination, p.id, push)
    if (destination === 'editor') {
      preferences.setItem('studio:started', '1')
      tabStorage.setItem('studio:active', p.id)
      preferences.setItem('studio:last', p.id)
      setCurrentId(p.id)
    }
    displayPreview(false)
    setConflict(false)
    setGuiding(false)
    setProject(p)
    showOriginal(false)
    setInvalid(false)
    const last = tabStorage.getItem('studio:chat:' + p.id)
    setThread(p.threads.find((t) => t.id === last)?.id ?? p.threads[0].id)
    setDraft(undefined)
    setView(session?.bedrock && !session.account && !authThen && !p.threads.some(t => t.messages.length) ? 'edit' : 'chat')
    expand(false)
    if (p.id !== project?.id || screen !== 'editor') ready(null, 0)
    close()
  }
  function showIndex(s: Session, destination: 'home' | 'welcome', id: string, push = false) {
    setSession(s)
    setScreen(destination)
    setCurrentId(id)
    setProject(undefined)
    setThread('')
    setGuiding(false)
    setConflict(false)
    setMissing(false)
    setDraft(undefined)
    setInvalid(false)
    expand(false)
    displayPreview(false)
    ready(null, 0)
    route(destination, id, push)
    close()
  }
  async function run(fn: () => Promise<void>) {
    if (working.current) return false
    indexRefresh.current++
    working.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
      return true
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false
      const message = e instanceof Error ? e.message : ''
      if (e instanceof Error && 'resetAt' in e && typeof e.resetAt === 'number') {
        const shared = /shared/i.test(message)
        setSharedLimit(shared)
        tabStorage.setItem('studio:limit', shared ? 'shared' : 'personal')
        setResetAt(e.resetAt)
        setError((shared ? 'Studio’s shared AI capacity is used up for today. Chat resets ' : 'Daily AI limit reached. Chat resets ') + new Date(e.resetAt).toLocaleString() + '. You can still edit and download.')
        return false
      }
      if (message.includes('move your guest projects')) {
        setTransferNeeded(true)
        setError('Confirm that you want to bring your guest résumés into this account.')
      } else if (e instanceof TypeError && /fetch|network/i.test(message)) {
        setError('Studio couldn’t connect. Check your connection and try again.')
      } else if (message.startsWith('This project changed.')) {
        setError('This résumé changed in another window. Reload to see the latest version.')
      } else if (message === 'Project not found.') {
        setError('That résumé is no longer available.')
      } else {
        setError(message || 'We couldn’t finish that. Please try again.')
      }
      return false
    } finally {
      setBusy(false)
      working.current = false
    }
  }
  async function load(destination?: Screen, authenticated?: Session) {
    const s = authenticated ?? await api<Session>('/session')
    const linked = s.projects.find((p) => location.hash === '#resume/' + p.id)
    const knownProject = (id?: string | null) => s.projects.find((p) => p.id === id)?.id
    const id = linked?.id ??
      knownProject(tabStorage.getItem('studio:active')) ??
      knownProject(preferences.getItem('studio:last')) ?? s.projects[0]?.id
    if (!id) throw new Error('We couldn’t load your résumés. Please try again.')
    setTransferNeeded(false)
    const first =
      !s.account &&
      !s.guestProjects &&
      s.projects.length === 1 &&
      !!s.projects[0].sample &&
      s.projects[0].version === 1
    const start = first && !linked && location.hash !== '#home' &&
      (location.hash === '#welcome' || !preferences.getItem('studio:started'))
    const next = destination ?? (start ? 'welcome' : linked ? 'editor' : 'home')
    if (next !== 'editor') return showIndex(s, next, id)
    try {
      const p = await api<Project>('/projects/' + id)
      setSession(s)
      choose(p, 'editor', false)
    } catch (e) {
      if (authenticated) {
        showIndex(s, 'home', id)
        setError('You’re signed in. Reopen your résumé to continue editing.')
        return
      }
      if (!(e instanceof Error && 'status' in e && e.status === 404)) throw e
      await load('home')
      setError('That résumé is no longer available. We’ve updated your list.')
    }
  }
  async function refreshIndex() {
    const request = ++indexRefresh.current
    try {
      const latest = await api<Session>('/session')
      if (request !== indexRefresh.current) return
      if (!latest.projects.length) throw new Error()
      if (!latest.projects.some(p => p.id === currentId)) setCurrentId(latest.projects[0].id)
      setSession(latest)
      setStaleIndex(false)
    } catch {
      if (request === indexRefresh.current) setStaleIndex(true)
    }
  }
  function visit(id?: string, push = true, task?: 'manage' | 'jobCopy' | 'review') {
    if (dirty) return setError('Save or cancel your edits first.')
    if (working.current) return
    if (!id) {
      // Navigation stays responsive even if refreshing the list is slow.
      showIndex(session!, 'home', currentId, push)
      void refreshIndex()
      return
    }
    void run(async () => {
      if (task && document.activeElement instanceof HTMLElement) modalOpener.current = document.activeElement
      setOpening(session?.projects.find(p=>p.id===id)?.title ?? 'résumé')
      try {
        const p = await api<Project>('/projects/' + id)
        if (task === 'review') {
          choose(p, 'editor', push)
          const review = pendingThread(p)
          if (review) setThread(review.id)
          else setError('This suggestion has already been resolved. You’re viewing the latest résumé.')
        } else {
          choose(p, task ? 'home' : 'editor', push)
          if (task) setModal(task)
        }
      } catch (e) {
        route(screen, currentId, false)
        if (e instanceof Error && 'status' in e && e.status === 404) {
          await load('home')
          setError('That résumé is no longer available. We’ve updated your list.')
          return
        }
        throw e
      } finally {
        setOpening('')
      }
    })
  }
  useEffect(() => {
    // Some phone browsers resize only the visual viewport for the keyboard.
    const viewport = window.visualViewport
    if (!viewport || screen !== 'editor') return
    const root = document.documentElement
    function fitKeyboard() {
      if (viewport && viewport.scale === 1 && window.innerHeight - viewport.height > 100)
        root.style.setProperty('--keyboard-height', viewport.height + 'px')
      else root.style.removeProperty('--keyboard-height')
    }
    fitKeyboard()
    viewport.addEventListener('resize', fitKeyboard)
    return () => {
      viewport.removeEventListener('resize', fitKeyboard)
      root.style.removeProperty('--keyboard-height')
    }
  }, [screen])
  useEffect(() => {
    if (!initial.current) {
      initial.current = true
      void run(load)
    }
  }, [])
  useEffect(() => {
    if (!session) return
    document.title = (welcome ? 'Create a résumé' : home ? 'Your résumés' : project?.title ?? 'Résumé') + ' · Udbhavi Studio'
    const navigate = () => {
      if (working.current || modal || dirty) {
        route(screen, currentId)
        if (dirty) setError('Save or cancel your edits first.')
        return
      }
      if (location.hash === '#welcome' && !session.account && !session.guestProjects && session.projects.length === 1) {
        indexRefresh.current++
        showIndex(session, 'welcome', currentId)
        return
      }
      const target = session.projects.find(p => location.hash === '#resume/' + p.id)
      if (!target && location.hash.startsWith('#resume/')) {
        void run(load)
        return
      }
      visit(target?.id, false)
    }
    const shortcut = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && view === 'edit' && screen === 'editor') {
        e.preventDefault()
        if (dirty && !working.current) save()
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !modal && !working.current && !welcome) {
        e.preventDefault()
        if (home) document.querySelector<HTMLInputElement>('.library-filter input')?.focus()
        else open('projects')
      }
    }
    const resumeTab = () => {
      if (home && !modal && !working.current && document.visibilityState === 'visible') void refreshIndex()
    }
    document.addEventListener('visibilitychange', resumeTab)
    window.addEventListener('popstate', navigate)
    window.addEventListener('keydown', shortcut)
    return () => {
      document.removeEventListener('visibilitychange', resumeTab)
      window.removeEventListener('popstate', navigate)
      window.removeEventListener('keydown', shortcut)
    }
  }, [currentId, project, session, modal, dirty, screen, view, draft])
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
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) expand(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const action = (data: object, chat?: ChatControls) =>
    run(async () => {
      const body = {
        version: project!.version,
        ...('type' in data && data.type === 'chat' && { allowImages }),
        ...data,
        ...('type' in data && data.type === 'chat' && ai && reviewFirst && { direct: false }),
      }
      const response = chat ? sendChat(path, body, chat) : api<Project>(path, body)
      const updated = await response.catch((error) => {
        chat?.onFailure?.(!error.status || error.status >= 500 || error.status === 429)
        chat?.signal?.throwIfAborted()
        if (error.status === 409 && /changed|no longer current/i.test(error.message)) setConflict(true)
        if (error.status === 404 && /project not found/i.test(error.message)) {
          setConflict(true)
          setMissing(true)
        }
        throw error
      })
      setConflict(false)
      if ('type' in data && (data.type === 'target' || data.type === 'chat') && updated.id !== project?.id) {
        if (data.type === 'chat') forgetChatDrafts([threadId])
        setSession(current => current && rememberProject(current, updated))
        choose(updated)
        notify('Created “' + updated.title + '” · version ' + updated.version)
        return
      }
      if (updated.version === project?.version) updated.resume = project.resume
      setProject(updated)
      setSession(current => current && rememberProject(current, updated))
      setDraft(undefined)
      setInvalid(false)
      if ('type' in data) {
        if (data.type === 'coachingNote') notify('Goal & tone saved')
        if (data.type === 'reverseEdit' && 'direction' in data)
          notify(data.direction === 'undo' ? 'Last edit undone' : 'Edit restored')
        if (data.type === 'save' || ((data.type === 'reply' || data.type === 'chat') && updated.version !== project?.version))
          notify('Changes saved to “' + updated.title + '” · version ' + updated.version)
      }
      if ('type' in data && data.type === 'renameThread') return
      if ('type' in data && data.type === 'deleteThread') {
        forgetChatDrafts(
          project!.threads
            .filter((t) => !updated.threads.some((next) => next.id === t.id))
            .map((t) => t.id),
        )
        if (!updated.threads.some((t) => t.id === threadId)) {
          setThread(updated.threads[0].id)
          setGuiding(false)
          showOriginal(false)
        }
        return
      }
      if ('type' in data && (data.type === 'reply' || data.type === 'chat')) showOriginal(false)
      if ('type' in data && data.type === 'thread') {
        if ('continuation' in data && data.continuation) {
          const next = updated.threads[0].id
          const draft = chatDrafts.current.get(threadId)
          if (draft) chatDrafts.current.set(next, draft)
          chatDrafts.current.delete(threadId)
          setQuotes((current) => {
            if (!current[threadId]) return current
            const moved = { ...current, [next]: current[threadId] }
            delete moved[threadId]
            return moved
          })
        }
        setGuiding(false)
        setThread(updated.threads[0].id)
        setView('chat')
      }
      close()
    })
  async function createProject(name: string, resume?: Resume, guide = false, review?: string, coach = false) {
      const p = await api<Project>('/projects', { title: name, resume, review, coach, jobDescription: modal === 'import' && importMode === 'draft' && noteJob ? noteJob : undefined })
      setSession(current => current && rememberProject(current, p))
      choose(p)
      setGuiding(guide && questions(p.resume).length > 0)
      if (coach && session?.bedrock) {
        setView('chat')
        startWalkthrough({ thread: p.threads[0].id })
      }
      if (modal === 'import') {
        if (session?.bedrock && !session.account) setView('edit')
        if (ai && draftAnswer.trim()) startWalkthrough({ thread: p.threads[0].id, message: draftAnswer.trim() })
        if (!session?.account && session?.bedrock && phone) displayPreview(true)
      }
      if (!resume) setView('edit')
  }
  const create = (...args: Parameters<typeof createProject>) => run(() => createProject(...args))
  function importDraft(f: File, template?: Template) {
    if (dirty) return setError('Save or cancel your edits first.')
    void run(async () => {
      const controller = new AbortController()
      readingFile.current = controller
      setReading('Reading ' + f.name + ' on this device…')
      try {
        const result = await extract(f, (page, total, scan) => {
          controller.signal.throwIfAborted()
          if (scan || total > 1) setReading((scan ? 'Recognizing English text on page ' : 'Reading page ') + page + ' of ' + total + ' on this device…')
        }, controller.signal)
        controller.signal.throwIfAborted()
        setOriginalPdf(/\.pdf$/i.test(f.name) ? f : undefined)
        setViewOriginal(false)
        setScanNote([
          result.scans.length ? 'Read from a scan on ' + (result.scans.length === 1 ? 'page ' : 'pages ') + result.scans.join(', ') + '. Check spellings, dates and numbers against the original.' : '',
          result.unreadable.length ? 'No text recovered on ' + (result.unreadable.length === 1 ? 'page ' : 'pages ') + result.unreadable.join(', ') + '. Check the original before saving.' : '',
        ].filter(Boolean).join(' '))
        const r = result.resume
        // Prepare a single coherent review, even if some fields need correction.
        // withTemplate deliberately leaves invalid intermediate fields editable.
        const selected = template ? withTemplate(r, template) : result.hasDesign ? r : {
          ...r, template: suggestedForNotes([r.role, r.experience[0]?.title, r.summary, r.skills].filter(Boolean).join(' ')),
        }
        open('import')
        showDraft(false)
        setEditReview(false)
        setMachine(undefined)
        setDraftAnswer('')
        setImportMode('import')
        setLayoutOnly(false)
        setDesignImport(!!session?.bedrock && !template && !result.hasDesign)
        setBackup(undefined)
        setSource(result.source)
        setLinks(result.links)
        setInitialImport(selected)
        setImported(selected)
        setTitle(f.name.replace(/\.[^.]+$/, '').trim().slice(0, 72) || 'My résumé')
      } finally {
        readingFile.current = null
        setReading('')
      }
    })
  }
  const upload = () => {
    importTemplate.current = undefined
    file.current?.click()
  }
  const validation = useMemo(() => imported && schema.safeParse(imported), [imported])
  const issue = imported && validation && !validation.success
    ? fieldIssue(imported, validation.error.issues[0])
    : undefined
  function generate(mode: 'draft' | 'import') {
    if (mode === 'import' && !validation?.success) {
      setEditReview(true)
      return
    }
    if (mode === 'draft' && isPostingOnly(notes)) {
      if (notes.length > 12000) return setError('Shorten the posting to 12,000 characters.')
      setNoteJob(notes)
      setNotes('')
      setError('What’s one task you’ve done that relates to this job?')
      return
    }
    if (!session?.account) {
      afterAuth(mode === 'import' ? 'import' : 'notes')
      setModal('login')
      return
    }
    const fromFile = mode === 'import'
    const text = fromFile ? source : notes
    const onlyDesign = fromFile && layoutOnly
    if (!onlyDesign && (text.length > 24000 || (fromFile && links.length > 40))) {
      setError(
        'Kimi can read up to 24,000 characters and 40 links. Shorten your notes or edit the résumé yourself.',
      )
      return
    }
    void run(async () => {
      setDrafting(true)
      const controller = new AbortController()
      draftRequest.current = controller
      const began = performance.now()
      try {
        const seed = fromFile
          ? imported!
          : (noteSeed ?? blank())
        const result = await api<DraftResult>(onlyDesign ? '/design' : '/draft', onlyDesign ? { resume: seed } : {
          mode,
          composeLayout: fromFile ? designImport : designNotes,
          allowImages,
          text,
          resume: seed,
          links: fromFile ? links : [],
        }, 'POST', controller.signal)
        controller.signal.throwIfAborted()
        setDraftAnswer('')
        if (fromFile && !onlyDesign && initialImport) {
          const protectedDraft = keepCorrections(initialImport, seed, result.resume)
          if (protectedDraft.kept.length) {
            result.resume = protectedDraft.result
            result.checks = ['Kept your edits to ' + protectedDraft.kept.join(', ') + '.', ...(result.checks ?? [])]
          }
        }
        setBackup(fromFile ? imported : undefined)
        setViewOriginal(false)
        setMachine({ ...result, onlyDesign })
        showDraft(fromFile || !phone)
        setEditReview(false)
        setImported(result.resume)
        setImportMode(mode)
        if (!fromFile) {
          setLinks([])
          setSource(notes)
          setDesignImport(false)
          setTitle(noteJob ? jobTitle(noteJob) : (result.resume.role || result.resume.name || 'My résumé').slice(0, 72))
        }
        setModal('import')
        requestAnimationFrame(() => requestAnimationFrame(() => {
          performance.measure('studio.draft.visible', { start: began })
        }))
      } finally {
        draftRequest.current = null
        setDrafting(false)
      }
    })
  }
  function save() {
    const validation = schema.safeParse(draft)
    if (!validation.success && draft) {
      const problem = fieldIssue(draft, validation.error.issues[0])
      setError(problem.label + ' · ' + problem.reason)
      focusField(problem.path)
      return
    }
    void action({ type: 'save', resume: draft })
  }
  if (!session || (screen === 'editor' && !project)) return <Loading error={error} retry={() => void run(load)} />
  const thread = active
  const current = session.projects.find(p => p.id === currentId) ?? session.projects[0]
  const account = session.account
  const guestWork =
    !account &&
    (transferNeeded ||
      !!session.guestProjects ||
      session.projects.length > 1 ||
      (project?.version ?? current.version ?? 1) > 1 ||
      (project?.threads.length ?? 0) > 1 ||
      (thread?.messages.length ?? 0) > 2 ||
      !!thread?.messages[1]?.status ||
      !!thread?.skipped)
  const exportLabel = reviewing
    ? 'Export revised PDF'
    : dirty && !invalid
      ? 'Export draft PDF'
      : 'Export PDF'
  async function signedOut() {
    setResetAt(0)
    setNoteJob('')
    clearAttempts()
    setChatSetup(undefined)
    setDraftAnswer('')
    clearThumbnails()
    chatDrafts.current.clear()
    for (const p of session!.projects) tabStorage.removeItem('studio:chat:' + p.id)
    preferences.removeItem('studio:started')
    preferences.removeItem('studio:last')
    tabStorage.removeItem('studio:active')
    setHistory([])
    setProject(undefined)
    setSession(undefined)
    setImported(undefined)
    setBackup(undefined)
    setMachine(undefined)
    setNoteSeed(undefined)
    setNotes('')
    setSource('')
    setLinks([])
    setQuotes({})
    setTitle('')
    startWalkthrough(undefined)
    ready(null, 0)
    close()
    await load('welcome')
  }
  const aiDraftButton = (mode: 'draft' | 'import') => limited ? (
    <div><small>AI resets {resetLabel}. You can still edit by hand.</small>
      <button className="quiet" onClick={() => mode === 'import' ? setEditReview(true) : open('create')}>Edit details</button>
    </div>
  ) : drafting ? (
    <div className="draft-progress" role="status">
      <LoaderCircle className="spin" />
      <span>{mode === 'draft' ? 'Checking your notes and preparing the page…' : 'Checking the layout. Your import is still here.'}</span>
      <button className="quiet" onClick={() => draftRequest.current?.abort()}>Cancel</button>
    </div>
  ) : (
    <button
      type="button"
      className={mode === 'draft' ? 'primary' : 'outline'}
      disabled={busy || (mode === 'draft' ? !notes.trim() : !validation?.success)}
      onClick={() => generate(mode)}
    >
      <WandSparkles />
      {!account
          ? 'Sign in to use Kimi'
          : mode === 'import'
            ? layoutOnly ? 'Restyle page' : 'Organize with Kimi'
            : 'Write my first draft'}
    </button>
  )
  function templateChoice(mode: 'notes' | 'import', template: Template) {
    const automatic = mode === 'notes' && designNotes
    const flexible = mode === 'import' && !machine && designImport
    const custom = mode === 'import' && !!imported?.structure
    return (
      <div className="suggested draft-design">
        {automatic || flexible || custom ? <Mark size={25} /> :
          <img src={'/templates/' + template + '.png'} width="34" height="48" alt="" />}
        <div>
          <b>{automatic ? 'Let Kimi design the page' : flexible ? 'Automatic layout' : custom ? 'Custom layout' : template}</b>
          <small>{automatic ? 'Kimi chooses the order, font and spacing.' : flexible ? 'Choose a different style any time.' : custom ? 'Based on your content' : designs[template].forWhom}</small>
        </div>
        <span className="grow" />
        <button
          type="button" disabled={busy}
          onClick={() => {
            setGalleryReturn(mode)
            setEditReview(false)
            setModal('browse')
          }}
        >
          {automatic ? 'Choose template' : 'Change template'}
        </button>
        {mode === 'notes' && !designNotes &&
          <button type="button" disabled={busy} onClick={() => {
            setNoteSeed(seed => seed && { ...seed, template: 'Editorial' })
            setDesignNotes(true)
          }}>Let Kimi choose</button>}
      </div>
    )
  }
  const imageChoice = session.visualReview !== false && (
    <label className="image-choice">
      <input
        type="checkbox"
        checked={allowImages}
        disabled={busy}
        onChange={(e) => {
          const enabled = e.target.checked
          preferences.setItem('studio:images', enabled ? 'on' : 'off')
          setVisualReview(enabled)
        }}
      />
      <span>
        Let Kimi check how the page looks
        <small>
          Kimi can see pictures of up to three pages per version. We hide your name, contact line and link labels.
          Turn this off to share only text and spacing details from this browser.
        </small>
      </span>
    </label>
  )
  const disclosure = (
    <>
      <small>
        {account
          ? 'Kimi will read your notes as written. You can review the draft before saving it.'
          : 'Sign in to share your notes with Kimi, your AI résumé coach.'}
      </small>
    </>
  )
  const errorBox = (error || conflict) && (
    <div role="alert" className="notice">
      <span>{missing ? 'This résumé was deleted elsewhere. You can save your edits as a copy.' : error || 'This résumé changed in another window.'}</span>
      {!conflict && (
        <button type="button" className="icon" aria-label="Dismiss message" onClick={() => setError('')}>
          <X />
        </button>
      )}
      {conflict && project && (
        <div className="row">
          {draft && (
            <button
              onClick={() =>
                download(
                  new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }),
                  'unsaved-resume.json',
                )
              }
            >
              Download my edits
            </button>
          )}
          {missing && draft && !invalid && schema.safeParse(draft).success && (
            <button disabled={busy} onClick={() => create((project.title.slice(0, 60) + ' recovered'), draft)}>
              Save a copy
            </button>
          )}
          <button
            disabled={busy}
            onClick={() => {
              if (missing) {
                protect('Return to your résumés without saving these edits.', () => void run(() => load('home')))
                return
              }
              protect('Load the latest saved version and lose your unsaved edits.', () => {
                void run(async () => {
                  try {
                    choose(await api<Project>(path))
                  } catch (e) {
                    if (e instanceof Error && 'status' in e && e.status === 404) setMissing(true)
                    throw e
                  }
                })
              })
            }}
          >
            {missing ? 'All résumés' : 'Load latest'}
          </button>
        </div>
      )}
    </div>
  )
  const nameInput = (
    <label>
      Résumé name
      <input
        name="projectName"
        autoComplete="off"
        value={title}
        maxLength={72}
        required
        placeholder="e.g. UX Researcher"
        onChange={(e) => setTitle(e.target.value)}
      />
    </label>
  )
  const projectMenu = project && (
    <>
      <div className="row">
        <button className="primary" onClick={() => open('create')}>
          <Plus />
          New résumé
        </button>
        <button className="outline" onClick={upload}>
          <Upload />
          Import
        </button>
      </div>
      {session.bedrock && (
        <button className="item" onClick={() => open('notes')}>
          <WandSparkles />
          Start from rough notes
        </button>
      )}

      <ProjectList compact projects={session.projects} current={project.id} open={id => visit(id)} busy={busy} />
    </>
  )
  const fileName = [proof?.name, project?.title].filter((part, i, all) => part && all.indexOf(part) === i)
    .join(' - ') + (reviewing ? ' - Revised' : dirty ? ' - Draft' : ' - Resume')
  const downloads = project && r && proof && (
    <>
      {!home && <>
        <p>{reviewing ? 'PDF and Word include the proposed changes.' : dirty ? 'PDF and Word include your unsaved edits.' : 'Choose a file format for your résumé.'}</p>
        <button className="item" disabled={!pdf || invalid} onClick={() => {
          if (report?.warnings.some(w => w.startsWith('Missing PDF font glyphs'))) return open('layout')
          if (!pdf) return
          download(pdf, fileName + '.pdf')
          close()
          notify('PDF download started')
        }}><Download />{exportLabel}</button>
      </>}
      <button className="item" disabled={busy || invalid || !schema.safeParse(proof).success}
        onClick={() => void run(async () => {
          const { buildDocx } = await import('./docxExport.ts')
          download(buildDocx(home ? project.resume : proof), fileName + '.docx')
          close()
          notify('Word download started')
        })}>
        <FileDown /> Download as Word
      </button>
      <small>Page counts refer to the PDF. Word may reflow text depending on your fonts and printer settings.</small>
      <button className="item" onClick={() => {
        download(new Blob([JSON.stringify(project.resume, null, 2)], { type: 'application/json' }), fileName.replace(/ - (?:Draft|Revised)$/, ' - Resume') + '.json')
        close()
        notify('Backup download started')
      }}>
        <FileDown /> Download a backup
      </button>
      <small>A backup contains the last saved résumé and layout. Chats and past versions stay here.</small>
      {!home && <button className="quiet" disabled={!pdf || !report} onClick={() => open('ats')}>{pdfCheckTitle}</button>}
    </>
  )
  const projectActions = project && (
    <>
      <h3>{home ? project.title : 'This résumé'}</h3>
      {project.originalId && session.projects.some(p => p.id === project.originalId) &&
        <button className="item" onClick={() => visit(project.originalId)}><ArrowLeft />Open original résumé</button>}
      {home && <button className="item" onClick={() => visit(project.id)}><FileText />Open résumé</button>}
      {home && ai && !pending && <button className="item" onClick={() => open('jobCopy')}><BriefcaseBusiness />Make a copy for a job</button>}
      <button className="item" onClick={() => open('rename')}>
        <PenLine />
        Rename
      </button>
      <button
        className="item"
        onClick={() => create(project.title.slice(0, 67).trimEnd() + ' copy', project.resume)}
      >
        <Copy />
        Make a copy
      </button>
      {home && downloads}
      <details className="advanced-tools">
        <summary>Advanced</summary>
        <button
          className="item"
          disabled={busy}
          onClick={() => {
            choose(project)
            setView('source')
          }}
        >
          <Braces />
          Edit résumé data (JSON)
        </button>
        <small>To restore a backup, choose Import and select the file. It includes your saved text and layout, without chats or past versions.</small>
      </details>
      {session.projects.length > 1 && (
        <button className="item danger" onClick={() => open('remove')}>
          <Trash2 />
          Delete this résumé
        </button>
      )}
    </>
  )
  return (
    <main
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        if (++fileDepth.current === 1 && !busy && !dirty && !modal) setDragging(true)
      }}
      onDragLeave={() => {
        fileDepth.current = Math.max(0, fileDepth.current - 1)
        if (fileDepth.current === 0) setDragging(false)
      }}
      onDrop={(e) => {
        fileDepth.current = 0
        setDragging(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        if (modal || busy || dirty) return setError('Finish your current edit before importing.')
        if (e.dataTransfer.files.length !== 1) return setError('Drop one résumé at a time.')
        importDraft(e.dataTransfer.files[0])
      }}
      className={(expanded ? 'expanded ' : '') + 'view-' + (mobilePreview ? 'preview' : view)}
    >
      <input
        type="file"
        hidden
        accept=".txt,.docx,.pdf,.json"
        ref={file}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) importDraft(f, importTemplate.current)
          e.target.value = ''
        }}
      />
      <div className="notice-region" aria-live="polite">{notice && <span>{notice.text}</span>}</div>
      {discard && <DiscardDialog next={discard.next} keep={() => setDiscard(undefined)}
        discard={() => { setDiscard(undefined); discard.proceed() }} />}
      {dragging && <div className="drop-overlay"><Upload />Drop one résumé to review it</div>}
      {!modal && (reading || opening) && <div role="status" className="task-strip">
        <LoaderCircle className="spin" /><span>{reading || 'Opening ' + opening + '…'}</span>
        {reading && <button className="quiet" onClick={() => readingFile.current?.abort()}>Cancel import</button>}
      </div>}
      <div className="app-surface" inert={!!modal} aria-hidden={modal ? true : undefined}>
      {welcome ? (
        <Welcome
          busy={busy}
          begin={(text, job) => {
            setNoteJob(job ?? '')
            setNoteSeed(undefined)
            setNotes(text)
            if (session.account) setModal('notes')
            else {
              setWelcomeAuth(true)
              afterAuth('notes')
              setModal('login')
            }
          }}
          paste={text => importDraft(new File([text], 'My résumé.txt', { type: 'text/plain' }))}
          notes={session.bedrock ? () => open('notes') : undefined}
          upload={upload}
          scratch={() => open('create')}
          sample={() => visit(current.id)}
          login={() => open('login')}
          browse={() => open('browse')}
        />
      ) : home ? (
        <Dashboard
          session={session}
          current={current}
          review={id => visit(id, true, 'review')}
          manage={id => visit(id, false, 'manage')}
          jobCopy={ai ? id => visit(id, false, 'jobCopy') : undefined}
          account={() => open('account')}
          open={id => visit(id)}
          scratch={() => open('create')}
          upload={upload}
          notes={session.bedrock ? () => open('notes') : undefined}
          busy={busy}
        />
      ) : project && thread && r && (
        <>
          <h1 className="visually-hidden">{project.title} · Résumé editor</h1>
          <header>
            <button className="brand home-link" aria-label="All résumés" title="All résumés" disabled={busy} onClick={() => visit()}>
              <Mark size={32} />
              <span>Udbhavi</span>
            </button>
            <i className="divider" />
            <button
              disabled={busy}
              className="project"
              onClick={() => open('projects')}
              title="Résumé menu"
              aria-haspopup="dialog"
            >
              <FolderClosed />
              <span>{project.title}</span>
              <ChevronDown size={15} />
            </button>
            <button className="icon project-actions" aria-label="Résumé actions" title="Résumé actions"
              disabled={busy} aria-haspopup="dialog" onClick={() => open('manage')}><Ellipsis /></button>
            <span className="grow" />
            <span className="saved" role="status">
              {account && !dirty && !reviewing && <CloudCheck />}
              {dirty
                ? 'Unsaved edits'
                : busy
                  ? 'Working…'
                  : reviewing
                    ? 'Reviewing changes'
                    : account
                      ? 'Saved'
                      : 'Not signed in'}
            </span>
            <button
              aria-label={titles.history}
              title={titles.history}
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
              aria-label="Export" title="Export résumé" aria-haspopup="dialog"
              disabled={invalid || busy}
              data-preview={reviewing ? 'proposal' : dirty ? 'draft' : 'saved'}
              className="primary export"
              onClick={() => open('export')}
            >
              <Download />
              <span>Export</span><ChevronDown size={14} />
            </button>
            <button
              disabled={busy}
              className="avatar"
              aria-label="Account"
              title="Account"
              onClick={() => open('account')}
            >
              {account ? account.name.slice(0, 1).toUpperCase() : <UserRound />}
            </button>
          </header>
          {!modal && errorBox}
          <div className="workspace">
            <aside>
              <nav>
                <div role="tablist" aria-label="Résumé editor" onKeyDown={event => {
                  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]:enabled'))
                  const current = tabs.indexOf(event.target as HTMLButtonElement)
                  if (current < 0 || !['Home','End','ArrowLeft','ArrowRight'].includes(event.key)) return
                  event.preventDefault()
                  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
                    (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
                  tabs[next].focus()
                }}>
                <button role="tab" id="chat-tab" aria-controls="editor-panel"
                  tabIndex={view === 'chat' ? 0 : -1}
                  className={view === 'chat' && !guiding ? 'active' : ''}
                  aria-selected={view === 'chat'}
                  onClick={() =>
                    dirty
                      ? setError('Save or cancel your edits first.')
                      : (setGuiding(false), setView('chat'))
                  }
                >
                  <MessageCircle />
                  Chat
                </button>
                <button
                  disabled={busy}
                  className={view === 'edit' ? 'active' : ''}
                  role="tab" id="edit-tab" aria-controls="editor-panel"
                  tabIndex={view === 'chat' ? -1 : 0}
                  aria-selected={view !== 'chat'}
                  onClick={() =>
                    dirty && view !== 'edit'
                      ? setError('Save or cancel your edits first.')
                      : setView('edit')
                  }
                >
                  <PenLine />
                  Edit
                </button>
                </div>
                <button className="mobile" onClick={() => displayPreview(true)}>
                  <PanelRight />
                  Preview
                </button>
                <span className="grow" />
                {view === 'chat' && (
                  <>
                    <button
                      className="icon"
                      aria-label="All chats"
                      title="All chats"
                      disabled={busy}
                      onClick={() => open('threads')}
                    >
                      <MessagesSquare />
                    </button>
                    <button
                      className="icon"
                      aria-label="New chat"
                      title="New chat"
                      disabled={busy}
                      onClick={() =>
                        project.threads.length >= maxThreads
                          ? open('threads')
                          : action({ type: 'thread' })
                      }
                    >
                      <SquarePen />
                    </button>
                  </>
                )}
              </nav>
              <div className="editor-panel" role="tabpanel" id="editor-panel"
                aria-labelledby={view === 'chat' ? 'chat-tab' : 'edit-tab'}>
              {view === 'chat' && guiding ? (
                <Guide
                  r={r}
                  busy={busy}
                  save={(next) => action({ type: 'save', resume: next })}
                  skipped={thread.skipped ?? []}
                  finish={async (skipped) => {
                    if (
                      JSON.stringify(skipped) !== JSON.stringify(thread.skipped ?? []) &&
                      !(await action({
                        type: 'guide',
                        thread: thread.id,
                        revision: thread.revision ?? 0,
                        skipped,
                      }))
                    )
                      return
                    setGuiding(false)
                  }}
                />
              ) : view === 'edit' || view === 'source' ? (
                <>
                  {view === 'source' ? (
                    <Source
                      key={project.id + ':' + project.version}
                      resume={r}
                      change={updateDraft}
                      invalid={setInvalid}
                      save={() => {
                        if (dirty && !busy) save()
                      }}
                    />
                  ) : (
                    <div className="edit-scroll">
                      <ResumeFields value={r} onChange={updateDraft} />
                    </div>
                  )}
                  <div className="edit-footer">
                    {dirty && <small className="grow">Unsaved changes</small>}
                    {suggestion && !dirty && <small className="grow">Editing saved version</small>}
                    <button
                      className="quiet"
                      disabled={busy}
                      onClick={() => protect('Return to chat without saving these edits.', () => {
                        setDraft(undefined)
                        setInvalid(false)
                        setView('chat')
                        setError('')
                      })}
                    >
                      {dirty ? 'Discard' : 'Cancel'}
                    </button>
                    <button className="primary" disabled={!dirty || busy || invalid} onClick={save}>
                      Save changes
                    </button>
                  </div>
                </>
              ) : (
                <Chat
                  key={thread.id}
                  designAction={designAction}
                  hasDesignTool={hasDesignTool}
                  shortenAction={shortenAction}
                  showPreview={() => displayPreview(true)}
                  drafts={chatDrafts.current}
                  manageChats={project.threads.length >= maxThreads ? () => open('threads') : undefined}
                  checkPDF={() => open('ats')}
                  limited={limited}
                  sharedLimit={sharedLimit}
                  resetLabel={resetLabel}
                  editManually={() => setView('edit')}
                  download={() => open('export')}
                  editField={(path, text) => {
                    setView('edit')
                    focusField(path, text)
                  }}
                  editTarget={() => open('target')}
                  editPreferences={() => open('coachingNote')}
                  thread={thread}
                  projectTitle={project.title}
                  resume={r}
                  sampleKimi={!!session.bedrock && !!current.sample}
                  originalLink={project.originalId && session.projects.some(p => p.id === project.originalId) ? () => visit(project.originalId) : undefined}
                  version={project.version}
                  hints={questions(r).filter((q) => !thread.skipped?.includes(q.id))}
                  guide={() => setGuiding(true)}
                  addDetail={
                    report?.warnings.includes(contentQuestion(r)) && !reviewing
                      ? () => open('layout')
                      : undefined
                  }
                  pages={pages}
                  ready={!!pdf}
                  ai={ai}
                  reviewFirst={reviewFirst}
                  signIn={session.bedrock && !account ? () => open('account') : undefined}
                  start={walkthrough?.thread === thread.id ? () => startWalkthrough(undefined) : undefined}
                  firstMessage={walkthrough?.thread === thread.id ? walkthrough.message : undefined}
                  selection={quote?.text ?? ''}
                  staleSelection={
                    !!quote && (quote.version !== project.version || quote.proposal !== proposal)
                  }
                  clear={(expected) =>
                    setQuotes((current) => {
                      if (!expected || current[thread.id]?.text !== expected) return current
                      const next = { ...current }
                      delete next[thread.id]
                      return next
                    })
                  }
                  busy={busy}
                  settings={() => open('chatSettings')}
                  upload={upload}
                  action={action}
                />
              )}
              </div>
            </aside>
            <Splitter />
            <div className="mobile back">
              <button onClick={() => { if (session.bedrock && !account) setView('edit'); displayPreview(false) }}><ArrowLeft />Editor</button>
              <button onClick={() => open('read')}>Text view</button>
              {!dirty && !reviewing && <button onClick={() => {
                setView('edit')
                setGuiding(false)
                displayPreview(false)
              }}>Edit details</button>}
            </div>
            <Preview
              key={project.id}
              capture={proof === project.resume ? canvas => rememberThumbnail(project.id, project.version, canvas) : undefined}
              designVisible={setHasDesignTool}
              resume={proof!}
              edit={!busy && !dirty && !reviewing ? target => {
                expand(false)
                displayPreview(false)
                setGuiding(false)
                setView('edit')
                focusField(target.path, target.heading ? undefined : target.text)
              } : undefined}
              shorten={ai && !busy && !quote && !guiding && view === 'chat' && !pending && !chatFull(thread.messages.length)
                ? text => {
                  expand(false)
                  displayPreview(false)
                  shortenAction.current?.(text)
                } : undefined}
              quote={(text) => {
                if (dirty) {
                  setError('Save or cancel your edits first.')
                  return
                }
                expand(false)
                setGuiding(false)
                displayPreview(false)
                setView('chat')
                setQuotes((current) => ({
                  ...current,
                  [thread.id]: { text, version: project.version, proposal },
                }))
              }}
              comparison={
                compare
                  ? { saved: project.resume, original, toggle: () => showOriginal(!original) }
                  : undefined
              }
              expanded={expanded}
              expand={() => expand(!expanded)}
              template={() => open('templates')}
              design={
                ai && !guiding && view === 'chat' && !busy && !quote && !pending &&
                !chatFull(thread.messages.length) &&
                (r.summary || r.skills || r.credentials || entryKeys(r).some(key => r[key]?.length))
                  ? () => {
                      expand(false)
                      displayPreview(false)
                      designAction.current?.()
                    }
                  : undefined
              }
              spacing={() => open('spacing')}
              inspect={() => open('layout')}
              ready={ready}
            />
          </div>
        </>
      )}
      {(home || welcome) && !modal && errorBox}
      {home && staleIndex && !modal && (
        <div className="notice" role="alert">
          <span>This list may be out of date. Check your connection.</span>
          <button disabled={busy} onClick={() => void refreshIndex()}>Refresh list</button>
        </div>
      )}
      </div>
      {modal && (
        <Dialog
          title={modal === 'import' && machine ? 'Review your draft' : modal === 'chatSettings' && !ai ? 'Chat help' : titles[modal]}
          focusSearch={modal === 'projects'}
          wide={['import', 'templates', 'browse', 'spacing'].includes(modal)}
          close={
            authThen && !welcomeAuth && (modal === 'signup' || modal === 'login')
              ? () => {
                  setModal(authThen)
                  afterAuth(undefined)
                  setError('')
                }
              : modal === 'browse' && galleryReturn !== 'create'
                ? () => setModal(galleryReturn)
                : close
          }
          guardChanges={['notes', 'import', 'create', 'spacing', 'rename', 'layout', 'target', 'jobCopy', 'coachingNote'].includes(
            modal,
          )}
          locked={busy}
        >
          {reading && <div className="task-strip" role="status"><LoaderCircle className="spin" />{reading}<button className="quiet" onClick={() => readingFile.current?.abort()}>Cancel import</button></div>}
          {modal === 'coachingNote' && thread && (
            <CoachingPreferences note={thread.coachingNote ?? ''} busy={busy}
              save={note => action({ type: 'coachingNote', thread: thread.id, revision: thread.revision ?? 0, note })} />
          )}
          {modal === 'jobCopy' && pending && project && (
            <>
              <p>Review the suggested change to {project.title} before making a copy.</p>
              <button className="primary" onClick={() => visit(project.id)}>Review edit</button>
            </>
          )}
          {(modal === 'target' || (modal === 'jobCopy' && !pending)) && project && thread && (
            <JobDescription
              copyOnly={modal === 'jobCopy'}
              thread={thread}
              busy={busy}
              projectTitle={project.title}
              save={(jobDescription, copyTitle) =>
                action({
                  type: 'target',
                  thread: thread.id,
                  revision: thread.revision ?? 0,
                  jobDescription,
                  copyTitle,
                })
              }
            />
          )}
          {modal === 'notes' && (
            <>
              {noteJob && <div className="job-note">Job for the saved chat · {jobTitle(noteJob)} <button className="quiet" onClick={() => setNoteJob('')}>Remove job</button></div>}
              <p>Tell Kimi about your work, a project or the job you want. A few rough notes are enough.</p>
              <label>
                Background and goals
                <textarea
                  name="notes"
                  maxLength={24000}
                  rows={8}
                  placeholder="I’m applying for a customer support role. At the library, I helped visitors and trained two new volunteers."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={busy}
                />
              </label>
              <details className="draft-options"><summary>Layout and privacy</summary>
                {templateChoice('notes', noteTemplate)}
                {account && imageChoice}
              </details>
              {noteSeed?.role && <small>Target role · {noteSeed.role}</small>}
              {disclosure}
              <div className="notes-footer">{aiDraftButton('draft')}</div>
            </>
          )}
          {(modal === 'create' ||
            authThen === 'create' ||
            (modal === 'browse' && galleryReturn === 'create')) && (
            <div hidden={modal !== 'create'}>
              <StartForm
                initial={chosen}
                signedIn={!!account}
                upload={(template) => {
                  importTemplate.current = template
                  file.current?.click()
                }}
                notes={
                  session.bedrock
                    ? (seed, locked) => {
                        open('notes')
                        setDesignNotes(!locked)
                        setNoteSeed(locked ? seed : { ...blank(), name: seed.name, role: seed.role, earlyCareer: seed.earlyCareer })
                      }
                    : undefined
                }
                create={(name, r, chat) => {
                  if (chat && session.bedrock && !account) {
                    setChatSetup({ title: name, resume: r })
                    afterAuth('create')
                    setModal('login')
                    return
                  }
                  void create(name, r, !chat, undefined, chat)
                }}
                busy={busy}
                browse={(template) => {
                  setBrowsing(template)
                  setModal('browse')
                }}
              />
            </div>
          )}
          {modal === 'browse' && (
            <Gallery
              source={
                galleryReturn === 'import' && imported
                  ? imported
                  : {
                      ...blank(),
                      template:
                        galleryReturn === 'notes' ? noteTemplate : (browsing ?? chosen ?? 'Editorial'),
                    }
              }
              showDraft={
                galleryReturn === 'import' && previewDraft && schema.safeParse(imported).success
              }
              busy={busy}
              start
              apply={(next) => {
                if (galleryReturn === 'notes') {
                  setDesignNotes(false)
                  setNoteSeed(withTemplate(noteSeed ?? blank(), next.template))
                } else if (galleryReturn === 'import') {
                  setDesignImport(false)
                  setLayoutOnly(false)
                  setImported(next)
                  if (importMode === 'draft') {
                    setDesignNotes(false)
                    setNoteSeed(withTemplate(noteSeed ?? blank(), next.template))
                  }
                  if (backup) setBackup(withTemplate(backup, next.template))
                } else pick(next.template)
                setModal(galleryReturn)
              }}
            />
          )}
          {modal === 'read' && proof && <ReadingView resume={proof} />}
          {modal === 'ats' && (pdf && proof && report ?
            <PdfCheck blob={pdf} resume={proof} warnings={report.warnings} variant={reviewing ? 'Revised PDF' : dirty ? 'Draft PDF' : 'Saved PDF'} /> :
            <p role="status">Waiting for the PDF preview…</p>)}
          {modal === 'layout' && report && r && project && thread && (
            <>
              <p>
                {report.pages === 1
                  ? 'Your résumé fits on one page.'
                  : 'Your résumé spans ' +
                    report.pages +
                    ' pages. Two pages can be appropriate for substantial experience.'}
              </p>
              <button className="outline layout-check-btn" disabled={!pdf} onClick={() => open('ats')}><FileCheck2 />{pdfCheckTitle}</button>
              {report.bodyPt && (
                <small>
                  Body text · {report.bodyPt} pt{' '}
                  {report.autoFit ? ' · Spacing adjusted automatically' : ''}
                </small>
              )}
              {!!report.overflowLines && (
                <p>To fit one page, aim to cut about {report.overflowLines} lines.</p>
              )}
              {report.fill.map((fill, i) => (
                <div key={i} className="meter">
                  <span>Page {i + 1}</span>
                  <progress value={fill} max={100} />
                  <b>{fill}%</b>
                </div>
              ))}
              <small>Percentage of the available page height used, including spacing.</small>
              <small>
                {report.wordCount ?? 0} words · {report.bulletCount ?? 0} bullets ·{' '}
                {report.summaryLines ?? 0} summary lines
                {report.pages === 1 &&
                  (report.availableLines ?? 0) > 3 &&
                  ' · Room for roughly ' + report.availableLines + ' more lines'}
              </small>
              {report.warnings.some((w) => w.startsWith('Missing PDF font glyphs')) && (
                <>
                  <button
                    className="primary"
                    onClick={() => {
                      close()
                      displayPreview(false)
                      setView('edit')
                    }}
                  >
                    Edit affected fields
                  </button>
                  <button
                    disabled={!pdf || invalid}
                    onClick={() =>
                      pdf &&
                      download(
                        pdf,
                        fileName + '.pdf',
                      )
                    }
                  >
                    Export with missing characters
                  </button>
                </>
              )}
              {report.warnings.map((w) => (
                <p className="finding" key={w}>
                  {w.replace(/^Missing PDF font glyphs in /, 'Some characters may not appear in ')}
                </p>
              ))}
              {!dirty && !reviewing && longestBullet(r) && (
                <ReviewBullet
                  resume={r}
                  busy={busy}
                  save={(resume) => action({ type: 'save', resume })}
                  tighten={
                    ai
                      ? async () => {
                          if (
                            await action({
                              type: 'chat',
                              thread: thread.id,
                              text: 'Tighten my longest bullet',
                              tool: 'bullet',
                              pages,
                              ai: true,
                              direct: true,
                            })
                          ) {
                            setGuiding(false)
                            expand(false)
                            setView('chat')
                          }
                        }
                      : undefined
                  }
                />
              )}
              {report.pages === 1 && !dirty && !reviewing && report.fill[0] < 90 && (
                <>
                  {(r.compact ||
                    (r.bodySize && r.bodySize !== 'Auto') ||
                    (r.margins && r.margins !== 'Auto')) && (
                    <button
                      className="outline"
                      disabled={busy}
                      onClick={() => action({ type: 'save', resume: automaticLayout(r) })}
                    >
                      Use automatic spacing, size and margins
                    </button>
                  )}
                  {report.warnings.includes(contentQuestion(r)) &&
                    (detailTarget(r) ? (
                      <AddEvidence
                        resume={r}
                        busy={busy}
                        save={(resume) => action({ type: 'save', resume })}
                      />
                    ) : (
                      <button
                        className="outline"
                        onClick={() => {
                          close()
                          expand(false)
                          displayPreview(false)
                          setView('edit')
                        }}
                      >
                        Add a project or role
                      </button>
                    ))}
                </>
              )}
              {!report.warnings.length && (
                <p>The spacing and content look good. Give the PDF a final read before sending.</p>
              )}
              {!dirty && report.pages > 1 && (ai || (!session.bedrock && !r.compact)) && (
                <button
                  className="primary"
                  onClick={async () => {
                    if (
                      await action({
                        type: 'chat',
                        thread: thread.id,
                        text: 'Fit my résumé on one page',
                        pages,
                        ai,
                      })
                    ) {
                      setGuiding(false)
                      expand(false)
                      setView('chat')
                    }
                  }}
                >
                  {ai ? 'Ask Kimi to fit one page' : 'Test compact spacing'}
                </button>
              )}
            </>
          )}
          {modal === 'projects' && projectMenu}
          {modal === 'manage' && projectActions}
          {modal === 'export' && downloads}
          {modal === 'remove' && project && (
            <>
              <p>Delete “{project.title}” and all of its chats and versions? This cannot be undone.</p>
              <button
                className="outline danger"
                onClick={() =>
                  run(async () => {
                    await api(path, {}, 'DELETE')
                    forgetChatDrafts(project.threads.map((t) => t.id))
                    tabStorage.removeItem('studio:chat:' + project.id)
                    const remaining = session.projects.filter(item => item.id !== project.id)
                    if (!remaining.length) {
                      close()
                      setProject(undefined)
                      setSession(undefined)
                      return load('home')
                    }
                    const id = remaining.find(item => item.id === currentId)?.id ?? remaining[0].id
                    showIndex({ ...session, projects: remaining }, 'home', id)
                  })
                }
              >
                Delete permanently
              </button>
            </>
          )}
          {modal === 'rename' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void action({ type: 'rename', title })
              }}
            >
              {nameInput}
              <button className="primary" disabled={busy || !title.trim()}>
                Save name
              </button>
            </form>
          )}
          {modal === 'import' && imported && (
            <>
              {(links.length > 0 || scanNote) && (
                <div className="import-steps" aria-label="Review before saving">
                  <button onClick={() => { setEditReview(true); focusField('name') }}>1. Details</button>
                  <ChevronRight />
                  <button onClick={() => {
                    setViewOriginal(false)
                    setEditReview(false)
                    showDraft(false)
                    requestAnimationFrame(() => {
                      const list = document.querySelector<HTMLDetailsElement>('.review-body .link-list')
                      if (list) list.open = true
                      const target = list?.querySelector('summary') ?? document.querySelector<HTMLElement>('.scan-note')
                      target?.focus({ preventScroll: true })
                      target?.scrollIntoView({block:'nearest'})
                    })
                  }}>2. {links.length ? 'Check links' : 'Check scan'}</button>
                  <ChevronRight /><span>3. Save</span>
                </div>
              )}
              <div
                className={'review' + (editReview ? ' editing-fields' : '')}
                key={machine ? 'ai' : 'manual'}
              >
                <div className={'import-intro' + (machine && ai ? ' coach-review' : '')}>
                  {machine ? (
                    <>
                      <div>
                        <b>Kimi</b>
                        <small>{machine.opening ?? machine.text}</small>
                        {ai && !machine.onlyDesign && <textarea aria-label="Reply to Kimi" rows={1}
                          placeholder="Reply (optional)" maxLength={8000}
                          value={draftAnswer} disabled={busy} onChange={e => setDraftAnswer(e.target.value)} />}
                        {!!machine.checks?.length && <details className="source-checks">
                          <summary>Import notes</summary>
                          {machine.checks.map(note => <small key={note}>{note}</small>)}
                        </details>}
                      </div>
                      {backup ? (
                        <button
                          className="outline"
                          onClick={() => {
                            setImported(backup)
                            setDraftAnswer('')
                            showDraft(false)
                            setEditReview(false)
                            setMachine(undefined)
                          }}
                        >
                          <Undo2 />
                          {machine.onlyDesign ? 'Restore layout' : 'Go back to my import'}
                        </button>
                      ) : (
                        <button className="outline" onClick={() => setModal('notes')}>
                          Revise notes
                        </button>
                      )}
                    </>
                  ) : source && session.bedrock ? (
                    <>
                      <small>{issue ? 'Check the highlighted detail before sharing with Kimi.' : account
                        ? layoutOnly
                          ? 'Kimi uses your text and spacing to suggest a layout. Your words stay the same.'
                          : 'Kimi will read the text and links from your file. You can check the draft before saving.'
                        : 'Sign in for help from Kimi, your AI résumé coach.'}</small>
                      {aiDraftButton('import')}
                      {account && !issue && <details className="draft-options"><summary>Options</summary><label className="design-opt-in">
                        <select aria-label="How should Kimi help?" disabled={busy}
                          value={layoutOnly ? 'design' : designImport ? 'both' : 'extract'}
                          onChange={event => {
                            setLayoutOnly(event.target.value === 'design')
                            setDesignImport(event.target.value !== 'extract')
                          }}>
                          <option value="both">Organize text and design the page</option>
                          <option value="extract">Organize text only</option>
                          <option value="design">Design only · keep my wording</option>
                        </select>
                      </label></details>}
                    </>
                  ) : (
                    <p>Check names, dates and links before saving.</p>
                  )}
                </div>
                <div className="import-settings">
                  <button className="quiet" disabled={busy} onClick={() => {
                    setGalleryReturn('import')
                    setEditReview(false)
                    setModal('browse')
                  }}>Change template</button>
                  <small>{imported.structure ? 'Custom layout' : imported.template}</small>
                </div>
                <div className="review-reference">
                  <div className="review-tabs">
                    <button
                      aria-pressed={!editReview && !viewOriginal && previewDraft}
                      onClick={() => {
                        setViewOriginal(false)
                        setEditReview(false)
                        showDraft(true)
                      }}
                      disabled={drafting}
                    >
                      <FileText />
                      PDF preview
                    </button>
                    <button
                      aria-pressed={!editReview && !viewOriginal && !previewDraft}
                      onClick={() => {
                        setViewOriginal(false)
                        setEditReview(false)
                        showDraft(false)
                      }}
                      disabled={drafting}
                    >
                      {importMode === 'draft' && !phone
                        ? 'Your notes'
                        : source
                          ? 'Text view'
                          : 'File details'}
                    </button>
                    {originalPdf && <button disabled={drafting} aria-pressed={viewOriginal && !editReview}
                      onClick={() => { setEditReview(false); setViewOriginal(true); showDraft(false) }}>Original PDF</button>}
                    <button
                      className="review-edit"
                      aria-pressed={editReview}
                      onClick={() => setEditReview(true)}
                      disabled={drafting}
                    >
                      Edit details
                    </button>
                  </div>
                  <div className="review-body">
                    {machine && !machine.onlyDesign && backup && <ImportReview local={backup} current={imported}
                      update={setImported} inspect={path => { setEditReview(true); focusField(path) }} />}
                    {scanNote && <div role="status" tabIndex={-1} className="scan-note">{scanNote}</div>}
                    {viewOriginal && originalPdf ? <OriginalPdf file={originalPdf} /> : previewDraft ? (
                      <DraftPreview resume={imported} />
                    ) : (
                      <div className="review-source">
                        {!machine && (
                          <small>
                            Studio uses the details you’ve entered to make the PDF preview. Previewing
                            won’t share them with Kimi.
                          </small>
                        )}
                        {links.length > 0 && (
                          <details className="link-list">
                            <summary>Check {links.length} detected links</summary>
                            <small>
                              Assign links to contact details, entries or certificates. Each entry can
                              keep up to six links. Unassigned links stay out of the résumé.
                            </small>
                            {links.map((url) => (
                              <LinkPlacement
                                key={url}
                                url={url}
                                resume={imported}
                                onChange={setImported}
                              />
                            ))}
                          </details>
                        )}
                        {source ? importMode === 'draft' && !phone ? (
                          <pre>{source}</pre>
                        ) : (
                          <>
                            <ReadingView resume={imported} />
                            <details className="raw-import" open={!!scanNote}><summary>{importMode === 'draft' ? 'Your notes' : 'Original file text'}</summary><pre>{source}</pre></details>
                          </>
                        ) : (
                          <p>
                            This backup includes your résumé text, formatting and template.
                            Check the details or preview the PDF before saving a new copy.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="review-fields" inert={drafting}>
                  {nameInput}
                  <ResumeFields value={imported} onChange={setImported} />
                </div>
              </div>
              <div className="review-save">
                {issue ? (
                  <div className="field-alert" role="alert">
                    <span><b>{issue.label}</b> <span className="review-reason"> · {issue.reason}</span></span>
                    <button type="button" onClick={() => {
                      setEditReview(true)
                      focusField(issue.path)
                    }}>Review field</button>
                  </div>
                ) : !title.trim() ? (
                  <button className="quiet" onClick={() => {
                    setEditReview(true)
                    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.review-fields input[name="projectName"]')?.focus())
                  }}>Name your résumé</button>
                ) : (
                  <small>This saves a new résumé. Your other résumés stay as they are.</small>
                )}
                <button
                  disabled={busy || !title.trim() || !validation?.success}
                  className="primary"
                  onClick={() => create(title, imported, false, machine?.opening ?? machine?.text)}
                >
                  {busy && !drafting ? <><LoaderCircle className="spin" />Saving…</> : draftAnswer.trim() ? 'Save résumé and send reply' : 'Save résumé'}
                </button>
              </div>
            </>
          )}
          {modal === 'threads' && project && thread && (
            <ChatList
              threads={project.threads}
              current={thread.id}
              drafts={chatDrafts.current}
              allowJobs={!!ai}
              busy={busy}
              action={action}
              select={(id) => {
                setGuiding(false)
                setThread(id)
                close()
              }}
            />
          )}
          {modal === 'history' && comparison && project && (
            <VersionComparison
              {...comparison}
              current={project.resume}
              busy={busy}
              back={() => compareVersion(undefined)}
              restore={(field) => action({ type: 'restore', target: comparison.version, field })}
            />
          )}
          {modal === 'history' && !comparison && project && (
            <>
              <p>Restoring creates a new version. Existing versions stay available.</p>
              {history.map((v) => (
                <div key={v.version} className="item history-item">
                  <div className="grow">
                    <b>
                      Version {v.version} · {v.reason}
                    </b>
                    <small>{new Date(v.created).toLocaleString()}</small>
                  </div>
                  {v.version === project.version ? (
                    <small>Current</small>
                  ) : (
                    <div className="row">
                      <button
                        className="quiet"
                        aria-label={'Compare version ' + v.version}
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const saved = await api<Resume>(path + '/history/' + v.version)
                            compareVersion({ version: v.version, saved })
                          })
                        }
                      >
                        Compare
                      </button>
                      <button
                        className="outline"
                        disabled={busy}
                        onClick={() => action({ type: 'restore', target: v.version })}
                      >
                        Restore
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
          {modal === 'templates' && r && (
            <Gallery
              source={r}
              reviewing={false}
              busy={busy}
              apply={(next) => (next === r ? close() : action({ type: 'save', resume: next }))}
            />
          )}
          {modal === 'spacing' && r && (
            <Formatting
              resume={r}
              reviewing={false}
              busy={busy}
              save={(resume) => action({ type: 'save', resume })}
            />
          )}
          {modal === 'chatSettings' &&
            (ai ? (
              <>
                <p>These choices apply to all chats in this browser.</p>
                <label className="image-choice">
                  <input
                    type="checkbox"
                    checked={reviewFirst}
                    onChange={(e) => {
                      const enabled = e.target.checked
                      preferences.setItem('studio:reviewFirst', enabled ? 'on' : 'off')
                      setReviewFirst(enabled)
                    }}
                  />
                  <span>
                    Ask me before saving changes
                    <small>
                      Review each edit from Kimi and choose whether to keep it. When this is off, most edits
                      save automatically. You can undo the latest edit.
                    </small>
                  </span>
                </label>
                {imageChoice}
                <details className="chat-info">
                  <summary>What does Kimi see?</summary>
                  <p>
                    Kimi receives your message, résumé text, any text you select and up to 16 recent messages.
                    If you add a job description or a note about your goal and tone, Kimi sees those too.
                  </p>
                  <p>
                    We leave out your saved name, contact details and link addresses. Other text on the page
                    and anything you type in chat may still identify you. Use Edit to work without AI.
                  </p>
                </details>
                <details className="chat-info">
                  <summary>How does chat work?</summary>
                  <p>
                    Studio uses Kimi through Amazon Bedrock. The default model is Kimi K3.1.
                    Your daily allowance covers 10 AI requests. Internal repairs and page checks count only toward Studio’s shared limit.
                  </p>
                  <p>Use the square stop button to end a reply. A failed request stays in this tab until you edit or resend it, delete the chat or sign out.</p>
                </details>
              </>
            ) : (
              <p>
                AI is off. You can still answer questions about your experience or ask for simple changes.
                Try “Use Campus” or “Check my layout”. Switch between Auto-save and Ask first to choose when edits are saved.
              </p>
            ))}
          {modal === 'chatSettings' && <details className="chat-info">
            <summary>Keyboard shortcuts</summary>
            <p>{shortcutKey} + K opens your résumé list. {shortcutKey} + S saves in Edit. In chat, Shift + Enter starts a new line.</p>
          </details>}
          {modal === 'account' &&
            (account ? (
              <>
                <h3>{account.name}</h3>
                <p>{account.email}</p>
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const result = await fetch('/api/account/export')
                      if (!result.ok)
                        throw new Error('Could not download account data. Please try again.')
                      download(await result.blob(), 'udbhavi-account.json')
                    })
                  }
                >
                  <Download /> Download account data
                </button>
                <button className="danger" disabled={busy} onClick={() => open('deleteAccount')}>
                  Delete account
                </button>
                <button
                  className="outline"
                  onClick={() =>
                    run(async () => {
                      await api('/account/logout', {})
                      await signedOut()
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
                  Studio saves your résumés for seven days while you use this browser. Create an account
                  to keep them, or sign in and move them to your existing account.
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
          {modal === 'deleteAccount' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const password = new FormData(e.currentTarget).get('password')
                void run(async () => {
                  await api('/account', { password }, 'DELETE')
                  await signedOut()
                })
              }}
            >
              <p>
                This permanently deletes all your résumés, chats and saved versions. Download your data
                first if you want a copy.
              </p>
              <label>
                Current password
                <input
                  name="password"
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="current-password"
                />
              </label>
              <button className="danger" disabled={busy}>
                Permanently delete account
              </button>
            </form>
          )}
          {(modal === 'login' || modal === 'signup') && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = Object.fromEntries(new FormData(e.currentTarget))
                if (modal === 'signup' && data.confirmPassword !== data.password) {
                  setError('The passwords don’t match. Please try again.')
                  return
                }
                delete data.confirmPassword
                void run(async () => {
                  const result = await api<{session: Session}>('/account/' + modal, { ...data, transfer: data.transfer === 'on' })
                  const next = authThen
                  await load(screen === 'editor' ? 'editor' : 'home', result.session)
                  if (next === 'create' && chatSetup) {
                    await createProject(chatSetup.title, chatSetup.resume, false, undefined, true)
                    setChatSetup(undefined)
                  } else if (next) setModal(next)
                })
              }}
            >
              {modal === 'login' && guestWork && (
                <label className="transfer">
                  <input type="checkbox" name="transfer" required />
                  Bring my guest résumés, chats and past versions into this account.
                  This won’t replace my other résumés.
                </label>
              )}
              {authThen === 'create' ? (
                <small>
                  We’ll save your starting details and ask Kimi for the first question. Your name and contact fields stay out of that request.
                </small>
              ) : (
                authThen && (
                  <small>
                    Your {authThen === 'notes' ? 'notes' : 'import'} will be here after you sign in. You
                    can then choose to send them to Kimi.
                  </small>
                )
              )}
              {modal === 'signup' && (
                <label>
                  Display name
                  <input name="name" required maxLength={72} autoComplete="name"
                    defaultValue={(authThen === 'create' ? chatSetup?.resume.name : authThen === 'notes' ? noteSeed?.name : authThen === 'import' ? imported?.name : '')?.slice(0, 72)} />
                </label>
              )}
              <label key="email">
                Email
                <input type="email" name="email" required autoComplete="email" autoCapitalize="none" spellCheck={false} />
              </label>
              <PasswordField key={modal} signup={modal === 'signup'} />
              {modal === 'signup' && <PasswordField signup confirm />}
              <button className="primary" disabled={busy}>
                {busy ? <><LoaderCircle className="spin" />{modal === 'login' ? 'Signing in…' : 'Creating account…'}</> : <>{authThen === 'create'
                  ? modal === 'signup' ? 'Create account and start chat' : 'Sign in and start chat'
                  : titles[modal]}<ChevronRight /></>}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError('')
                  setModal(modal === 'signup' ? 'login' : 'signup')
                }}
              >
                {modal === 'signup' ? 'Already registered? Sign in' : 'Create an account'}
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

function Formatting({
  resume,
  reviewing,
  busy,
  save,
}: {
  resume: Resume
  reviewing: boolean
  busy: boolean
  save: (resume: Resume) => void
}) {
  const [draft, setDraft] = useState(resume)
  const [mobilePage, showPage] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const order = sectionOrder(draft)
  const options = {
    paperSize: ['A4', 'Letter'],
    typeface: faces,
    bodySize: ['Auto', '9', '10', '11', '12'],
    lineSpacing: lineSpacings,
    sectionGap: sectionGaps,
    margins: ['Auto', 'Narrow', 'Standard', 'Wide'],
    headings: ['Template', 'Rule', 'Underline', 'Plain', 'Band'],
    alignment: ['Template', 'Left', 'Center'],
    icons: ['Show', 'Hide'],
    emphasis: ['Auto', 'Metrics', 'Skills', 'Off'],
    linkStyle: ['Labels', 'URLs'],
    linkColor: ['Match', ...Object.keys(accents)],
    compact: ['Auto-fit', 'Compact'],
  }
  return (
    <>
      <div className={'review format-review' + (mobilePage ? ' page-open' : '')}>
        <div className="review-tabs">
          <button aria-pressed={!mobilePage} onClick={() => showPage(false)}>
            Settings
          </button>
          <button aria-pressed={mobilePage} onClick={() => showPage(true)}>
            PDF preview
          </button>
        </div>
        <div className="review-reference">
          <DraftPreview resume={draft} />
        </div>
        <div className="format-panel">
          <div className="template-reset">
            <b>{draft.structure ? 'Custom layout' : draft.template}</b>
            <button className="outline" onClick={() => setDraft(restoreTemplate(draft))}>
              {draft.structure ? 'Use ' + draft.template + ' defaults' : 'Restore template defaults'}
            </button>
          </div>
          <small>Resetting the layout keeps your text, custom headings and links.</small>
          <b>Accent color</b>
          {!draft.structure && designs[draft.template].accent !== 'Ink' && (
            <button
              className="quiet outline"
              onClick={() => setDraft({ ...draft, accent: designs[draft.template].accent })}
            >
              Use {draft.template}’s suggested color · {designs[draft.template].accent}
            </button>
          )}
          <div className="swatches">
            {(Object.keys(accents) as (keyof typeof accents)[]).map((accent) => (
              <button
                key={accent}
                aria-pressed={(draft.accent ?? 'Ink') === accent}
                onClick={() => setDraft({ ...draft, accent })}
              >
                <i style={{ background: accents[accent] }} />
                {accent === 'Ink' ? 'Black' : accent}
              </button>
            ))}
          </div>
          <div className="format-options">
            {draft.structure && (Object.keys(structure.shape) as (keyof typeof structure.shape)[]).map((key) =>
              <label key={key}>
                {{header: 'Page header', sections: 'Section labels', entries: 'Entry layout'}[key]}
                <select value={draft.structure![key]} onChange={e =>
                  setDraft({ ...draft, structure: { ...draft.structure!, [key]: e.target.value } })
                }>
                  {structure.shape[key].options.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
            )}
            {(Object.keys(options) as (keyof typeof options)[]).filter(key =>
              advanced || !['bodySize', 'lineSpacing', 'sectionGap', 'margins'].includes(key)
            ).map((key) => (
              <label key={key}>
                {labels[key]}
                <select
                  value={
                    key === 'compact'
                      ? draft.compact
                        ? 'Compact'
                        : 'Auto-fit'
                      : (draft[key] ??
                        (key === 'paperSize'
                          ? 'A4'
                          : key === 'typeface'
                            ? draft.structure ? 'Sans' : designs[draft.template].font
                            : key === 'linkStyle'
                              ? 'Labels'
                              : key === 'linkColor'
                                ? 'Match'
                                : key === 'emphasis' ||
                                    key === 'bodySize' ||
                                    key === 'margins' ||
                                    key === 'lineSpacing' ||
                                    key === 'sectionGap'
                                  ? 'Auto'
                                  : key === 'icons'
                                    ? 'Show'
                                    : 'Template'))
                  }
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      [key]: key === 'compact' ? e.target.value === 'Compact' : e.target.value,
                    })
                  }
                >
                  {options[key].map((value) => (
                    <option key={value} value={value}>
                      {value === 'Match' ? 'Same as accent' : value === 'Ink' ? 'Black' : value}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button type="button" className="quiet" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
            {advanced ? 'Hide size and spacing' : 'Adjust text size, spacing and margins'}
          </button>
          <b>Headings and section order</b>
          <small>Empty sections stay hidden in the PDF.</small>
          {order.map((block, i) => (
            <div className="sort-row" key={block}>
              <input
                aria-label={'Heading for ' + block}
                maxLength={40}
                value={draft.titles?.[block] ?? sectionName(draft, block)}
                onChange={(e) =>
                  setDraft({ ...draft, titles: { ...draft.titles, [block]: e.target.value } })
                }
              />
              {[-1, 1].map((step) => (
                <button
                  key={step}
                  aria-label={'Move ' + sectionName(draft, block) + (step < 0 ? ' up' : ' down')}
                  disabled={!order[i + step]}
                  onClick={() => {
                    const next = order.slice()
                    next.splice(i, 1)
                    next.splice(i + step, 0, block)
                    setDraft({ ...draft, lead: undefined, order: next })
                  }}
                >
                  {step < 0 ? '↑' : '↓'}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      <button
        className="primary"
        disabled={busy || !schema.safeParse(draft).success}
        onClick={() => save(draft)}
      >
        {reviewing ? 'Save changes and formatting' : 'Save formatting'}
      </button>
    </>
  )
}

function ReviewBullet({
  resume,
  busy,
  save,
  tighten,
}: {
  resume: Resume
  busy: boolean
  save: (r: Resume) => void
  tighten?: () => void
}) {
  const target = longestBullet(resume)!
  const [draft, setDraft] = useState(target.value)
  const text = draft.trim()
  const unchanged = text === target.value
  return (
    <form
      className="more-evidence"
      onSubmit={(event) => {
        event.preventDefault()
        if (!text || unchanged || busy) return
        save(replaceBullet(resume, target, text))
      }}
    >
      <label>
        {target.label}
        <textarea
          rows={5}
          value={draft}
          maxLength={target.value.length}
          onChange={(event) => setDraft(event.target.value.replace(/[\r\n]+/g, ' '))}
        />
      </label>
      <small>{text.length} characters · Aim for 180 or fewer.</small>
      {tighten && unchanged ? (
        <>
          <button type="button" className="primary" disabled={busy} onClick={tighten}>
            {busy ? <LoaderCircle className="spin" /> : <WandSparkles />}Shorten with Kimi
          </button>
          <small>Only this bullet goes to Kimi. You can undo the edit in chat.</small>
        </>
      ) : (
        <button className="primary" disabled={!text || unchanged || busy}>
          Save bullet
        </button>
      )}
    </form>
  )
}

function AddEvidence({
  resume,
  busy,
  save,
}: {
  resume: Resume
  busy: boolean
  save: (r: Resume) => void
}) {
  const [answer, setAnswer] = useState('')
  const target = detailTarget(resume)
  if (!target) return null
  const { section, index, entry } = target
  const value = answer.trim().replace(/^[•▪●–-]\s+/, '')
  const duplicate = entry.details.split('\n').some((l) => l.trim() === value)
  return (
    <form
      className="more-evidence"
      onSubmit={(e) => {
        e.preventDefault()
        if (!value || duplicate || busy) return
        const next = structuredClone(resume)
        next[section][index].details = [entry.details.trimEnd(), value].filter(Boolean).join('\n')
        save(next)
      }}
    >
      <label>
        New bullet for {entry.title}
        <textarea
          rows={3}
          maxLength={Math.min(4000 - entry.details.length - 1, 350)}
          placeholder="Describe one specific action and its outcome."
          value={answer}
          onChange={(e) => setAnswer(e.target.value.replace(/[\r\n]+/g, ' '))}
        />
      </label>
      {value && duplicate && <small>This bullet is already in the entry.</small>}
      <button className="primary" disabled={!value || duplicate || busy}>
        Add bullet
      </button>
    </form>
  )
}
