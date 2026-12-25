import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Plus,
  Check,
  ChevronDown,
  Trash2,
  ArrowUp,
  Paperclip,
  AlignLeft,
  ScanLine,
  Minimize2,
  Command,
  X,
  LoaderCircle,
  MessagesSquare,
} from 'lucide-react'
import {
  sections,
  labels,
  emptyEntry,
  type Resume,
  type Thread,
  type Message,
  type Entry,
} from '../shared/resume.ts'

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
export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <div className="modalTitle">
          <h2>{title}</h2>
          <button title="Close" className="icon" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function ResumeFields({ value: r, onChange }: { value: Resume; onChange: (r: Resume) => void }) {
  function field(key: 'name' | 'role' | 'contact' | 'summary' | 'skills' | 'credentials') {
    const props = {
      value: r[key] ?? '',
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        onChange({ ...r, [key]: e.target.value }),
    }
    return (
      <label key={key}>
        {labels[key]}
        {key === 'contact' && <small>Separate items with a vertical bar ( | ).</small>}
        {key === 'name' || key === 'role' ? (
          <input maxLength={240} {...props} />
        ) : (
          <textarea
            rows={key === 'summary' ? 5 : 3}
            maxLength={key === 'contact' ? 500 : key === 'summary' ? 2500 : 1800}
            {...props}
          />
        )}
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
      {sections.map((key) => {
        function change(rows: Entry[]) {
          onChange({ ...r, [key]: rows })
        }
        return (
          <section key={key}>
            <h3>{labels[key]}</h3>
            {r[key].map((entry, i) => (
              <details
                key={i}
                ref={(el) => {
                  if (el && !entry.title) el.open = true
                }}
              >
                <summary>{entry.title || 'New entry'}</summary>
                {(['title', 'subtitle', 'dates', 'details'] as const).map((k) => {
                  const props = {
                    value: entry[k],
                    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                      change(r[key].map((row, j) => (i === j ? { ...row, [k]: e.target.value } : row))),
                  }
                  return (
                    <label key={k}>
                      {
                        {
                          title: 'Title',
                          subtitle: 'Organization and location',
                          dates: 'Dates',
                          details: 'Details · one bullet per line',
                        }[k]
                      }
                      {k === 'details' ? (
                        <textarea rows={6} maxLength={4000} {...props} />
                      ) : (
                        <input maxLength={240} {...props} />
                      )}
                    </label>
                  )
                })}
                <label>
                  Reference link
                  <input
                    type="url"
                    placeholder="https://…"
                    maxLength={1200}
                    value={entry.link ?? ''}
                    onChange={(e) =>
                      change(r[key].map((row, j) => (i === j ? { ...row, link: e.target.value } : row)))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="danger"
                  onClick={() => change(r[key].filter((_, j) => i !== j))}
                >
                  <Trash2 />
                  Remove entry
                </button>
              </details>
            ))}
            <button
              type="button"
              className="quiet"
              disabled={r[key].length >= 15}
              onClick={() => change([...r[key], emptyEntry()])}
            >
              <Plus />
              Add entry
            </button>
          </section>
        )
      })}
      {field('skills')}
      {field('credentials')}
    </div>
  )
}

function Suggestion({
  m,
  decide,
  busy,
}: {
  m: Message
  decide: (accept: boolean) => void
  busy: boolean
}) {
  const [before, toggle] = useState(false)
  if (!m.change) return null
  const name =
    m.change.field === 'projectDetails'
      ? 'Project'
      : m.change.field === 'details'
        ? 'Experience'
        : labels[m.change.field]
  return (
    <article className={'suggestion ' + (m.status || '')}>
      <div className="suggest-head">
        <AlignLeft />
        {name}
        <span className="grow" />
        <button onClick={() => toggle(!before)}>
          {before ? 'Hide original' : 'Compare'}
          <ChevronDown className={before ? 'flip' : ''} size={14} />
        </button>
      </div>
      {before && <div className="old">{m.before || 'Previously empty'}</div>}
      <div className="rewrite">{m.change.value}</div>
      {m.impact && (
        <div className="impact">
          PDF ·{' '}
          {m.impact.from === m.impact.to
            ? 'Stays at ' + m.impact.to + ' page' + (m.impact.to === 1 ? '' : 's')
            : m.impact.from + ' → ' + m.impact.to + ' pages'}
          {m.impact.note && <small>{m.impact.note}</small>}
        </div>
      )}
      <footer>
        {m.status ? (
          <span className="decision">
            {m.status === 'applied' && <Check />}
            {m.status === 'applied'
              ? 'Applied'
              : m.status === 'outdated'
                ? 'Earlier version'
                : 'Discarded'}
          </span>
        ) : (
          <>
            <button className="primary" disabled={busy} onClick={() => decide(true)}>
              <Check />
              Apply change
            </button>
            <button className="quiet" disabled={busy} onClick={() => decide(false)}>
              Discard
            </button>
          </>
        )}
      </footer>
    </article>
  )
}

type ChatProps = {
  thread: Thread
  busy: boolean
  ready: boolean
  ai: boolean
  provider: () => void
  upload: () => void
  action: (body: object) => Promise<boolean>
  guide: () => void
  hints: import('../shared/guide.ts').Question[]
  warnings: string[]
  pages: number
}
export function Chat({
  thread,
  busy,
  ready,
  ai,
  provider,
  upload,
  action,
  pages,
  guide,
  hints,
  warnings,
}: ChatProps) {
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (log.current && (thread.messages.length > 2 || pending || thread.messages.at(-1)?.status))
      log.current.scrollTop = log.current.scrollHeight
  }, [thread.messages.length, pending, thread.messages.at(-1)?.status])
  async function send(text = draft) {
    if (!text.trim() || busy || !ready) return
    setPending(text)
    if (await action({ type: 'chat', thread: thread.id, text, pages, ai })) setDraft('')
    setPending('')
    input.current?.focus()
  }
  return (
    <>
      <div ref={log} className="conversation" role="log" aria-label="Chat messages">
        {!thread.messages.length && (
          <div className="empty">
            <Mark size={38} />
            <h2>{hints[0]?.title ?? 'What would you like to change?'}</h2>
            {hints.length > 0 ? (
              <>
                <p>{hints[0].why}</p>
                <button className="primary" onClick={guide}>
                  Complete my résumé
                </button>
              </>
            ) : (
              <>
                <p>Try “Set title to Product Designer” or attach a résumé to start a new project.</p>
              </>
            )}
          </div>
        )}
        {thread.messages.map((m, i) =>
          m.from === 'you' ? (
            <div key={i} className="bubble">
              {m.text}
            </div>
          ) : (
            <div className="answer" key={i}>
              <strong>
                <Mark size={22} />
                Udbhavi
              </strong>
              <p>{m.text}</p>
              <Suggestion
                busy={busy}
                m={m}
                decide={(accept) => void action({ type: 'reply', index: i, accept, thread: thread.id })}
              />
            </div>
          ),
        )}
        {pending && (
          <>
            <div className="bubble">{pending}</div>
            <div className="byline">
              <LoaderCircle className="spin" />
              Reviewing your résumé…
            </div>
          </>
        )}
      </div>
      <div className="composer-area">
        {pages > 1 && warnings.length > 0 && <small className="overflow-note">{warnings[0]}</small>}
        <div className="prompts">
          {hints.length > 0 && (
            <button disabled={busy} onClick={guide}>
              Fill gaps
            </button>
          )}
          <button disabled={busy || !ready} onClick={() => send('Check my layout')}>
            <ScanLine />
            Check layout
          </button>
          <button disabled={busy || !ready} onClick={() => send('Fit my résumé on one page')}>
            <Minimize2 />
            Fit to one page
          </button>
        </div>
        <div className="composer">
          <textarea
            ref={input}
            maxLength={3500}
            value={draft}
            aria-label="Message"
            placeholder="Ask Udbhavi to edit your résumé…"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <div className="compose-controls">
            <button className="icon" onClick={upload} title="Import résumé">
              <Paperclip />
            </button>
            <i className="divider" />
            <button className="model" onClick={provider}>
              {ai ? <MessagesSquare /> : <Command />}
              {ai ? 'Kimi K3.1' : 'Local editor'}
              <ChevronDown size={13} />
            </button>
            <span className="grow" />
            <button
              className="send"
              title="Send message"
              disabled={!ready || busy || !draft.trim()}
              onClick={() => send()}
            >
              <ArrowUp />
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
