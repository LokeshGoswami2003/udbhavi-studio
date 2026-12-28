import { useId, useLayoutEffect, useRef, useState } from 'react'
import {
  BriefcaseBusiness,
  ChevronDown,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { Thread } from '../shared/resume.ts'
import { maxThreads, selectionMarker } from '../shared/chat.ts'

export function ChatList({
  threads,
  current,
  drafts,
  allowJobs,
  busy,
  select,
  action,
}: {
  threads: Thread[]
  current: string
  drafts: Map<string, string>
  allowJobs: boolean
  busy: boolean
  select: (id: string) => void
  action: (data: object) => Promise<boolean>
}) {
  const [query, setQuery] = useState('')
  const [editing, edit] = useState<{ id: string; operation: 'rename' | 'delete' }>()
  const filter = query.trim().toLowerCase()
  const matches = threads.filter(
    (thread) =>
      !filter ||
      thread.title.toLowerCase().includes(filter) ||
      thread.coachingNote?.toLowerCase().includes(filter) ||
      thread.jobDescription?.toLowerCase().includes(filter) ||
      thread.messages.some((m) => m.text.toLowerCase().includes(filter)),
  )
  const selected = threads.find((thread) => thread.id === editing?.id)
  if (selected && editing) {
    const ref = { thread: selected.id, revision: selected.revision ?? 0 }
    const cancel = (
      <button type="button" disabled={busy} onClick={() => edit(undefined)}>
        Cancel
      </button>
    )
    if (editing.operation === 'rename')
      return (
        <form
          onSubmit={async (event) => {
            event.preventDefault()
            const title = String(new FormData(event.currentTarget).get('title')).trim()
            if (title && (await action({ type: 'renameThread', ...ref, title }))) {
              setQuery('')
              edit(undefined)
            }
          }}
        >
          <label>
            Chat name
            <input
              autoFocus
              name="title"
              defaultValue={selected.title}
              onFocus={(e) => e.target.select()}
              required
              pattern=".*\S.*"
              maxLength={72}
            />
          </label>
          <div className="chat-actions">
            {cancel}
            <button className="primary" disabled={busy}>
              Save name
            </button>
          </div>
        </form>
      )
    return (
      <div className="chat-delete">
        <h3>Delete “{selected.title}”?</h3>
        <p>
          This permanently deletes the messages, drafts, goal and tone note, job description and any
          unsaved changes in this chat. Your résumé and past versions will stay safe.
        </p>
        <div className="chat-actions">
          {cancel}
          <button
            className="danger"
            disabled={busy}
            onClick={async () => {
              if (await action({ type: 'deleteThread', ...ref })) {
                edit(undefined)
                setQuery('')
              }
            }}
          >
            Delete chat
          </button>
        </div>
      </div>
    )
  }
  return (
    <>
      {threads.length >= maxThreads ? (
        <p role="status">This résumé has {maxThreads} chats. Delete an old chat to start a new one.</p>
      ) : (
        <button className="primary" disabled={busy} onClick={() => action({ type: 'thread' })}>
          <Plus />
          New chat
        </button>
      )}
      <p>
        All chats here edit the same résumé.
        {allowJobs && ' You can make a separate copy when you attach a job description.'}
      </p>
      {threads.length > 1 && (
        <div className="chat-filter">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Search chats"
            placeholder="Search chats"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      {!matches.length && <p role="status">No chats match your search.</p>}
      <div className="chat-list">
        {matches.map((t) => {
          const status = [
            t.id === current && 'Current',
            drafts.get(t.id)?.trim() && 'Draft',
            t.messages.some((m) => m.change && !m.status) && 'For review',
            t.jobDescription && 'Job attached',
            t.coachingNote && 'Goal & tone saved',
          ].filter(Boolean)
          return (
            <div key={t.id} role="group" aria-label={t.title} className="chat-row">
              <button
                className="item"
                aria-current={t.id === current || undefined}
                aria-label={t.title}
                disabled={busy}
                onClick={() => select(t.id)}
              >
                <MessageCircle aria-hidden="true" />
                <b>
                  {t.title}
                  {!!status.length && <small>{status.join(' · ')}</small>}
                </b>
              </button>
              <button
                className="icon"
                title="Rename chat"
                aria-label="Rename chat"
                disabled={busy}
                onClick={() => edit({ id: t.id, operation: 'rename' })}
              >
                <Pencil />
              </button>
              <button
                className="icon danger"
                title="Delete chat"
                aria-label="Delete chat"
                disabled={busy}
                onClick={() => edit({ id: t.id, operation: 'delete' })}
              >
                <Trash2 />
              </button>
            </div>
          )
        })}
      </div>
    </>
  )
}

export function SelectedText({
  text,
  stale,
  remove,
}: {
  text: string
  stale: boolean
  remove: () => void
}) {
  const [expanded, expand] = useState(false)
  return (
    <>
      <div className="selection">
        <button
          type="button"
          className="quoted-text"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse selected text' : 'Read selected text'}
          onClick={() => expand(!expanded)}
        >
          <span>{text}</span>
          <ChevronDown className={expanded ? 'flip' : ''} />
        </button>
        <button type="button" aria-label="Remove selection" title="Remove selection" onClick={remove}>
          <X />
        </button>
      </div>
      {stale && (
        <small role="alert" className="too-long">
          The résumé changed. Select the passage again or remove the quote to send your message.
        </small>
      )}
    </>
  )
}

// Keep pastes readable in the transcript without trimming the stored message.
export function UserMessage({ text, onResize }: { text: string; onResize?: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const bubble = useRef<HTMLDivElement>(null)
  const resized = useRef(false)
  useLayoutEffect(() => {
    if (!resized.current) return
    resized.current = false
    if (expanded) {
      bubble.current?.focus({ preventScroll: true })
      bubble.current?.scrollIntoView({ block: 'start' })
    }
    onResize?.()
  }, [expanded, onResize])
  const id = useId()
  const long = text.length > 500 || text.split('\n').length > 8
  const visible =
    long && !expanded ? text.split('\n').slice(0, 4).join('\n').slice(0, 180).trimEnd() + '…' : text
  const marker = selectionMarker
  const split = visible.indexOf(marker)
  const displayLead = (raw: string) =>
    ({
      'Shorten this without losing the facts. Show me a preview.': 'Make this shorter.',
      'Make this stronger without changing the facts. Show me a preview.': 'Make this stronger.',
      'Rewrite this in plain language. Keep the facts the same. Show me a preview.':
        'Rewrite this in plain language.',
    })[raw.trim()] ?? raw
  return (
    <div className="bubble" ref={bubble} tabIndex={expanded ? -1 : undefined}>
      <div id={id}>
        {split < 0 ? (
          visible
        ) : (
          <>
            {displayLead(visible.slice(0, split))}
            <blockquote aria-label="Selected PDF text">
              {visible.slice(split + marker.length)}
            </blockquote>
          </>
        )}
      </div>
      {long && (
        <button
          type="button"
          className="expand-message"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => {
            resized.current = true
            setExpanded(!expanded)
          }}
        >
          {expanded ? 'Show less' : 'Show full message'}{' '}
          <ChevronDown className={expanded ? 'flip' : ''} />
        </button>
      )}
    </div>
  )
}

export function JobDescription({
  copyOnly = false,
  thread,
  projectTitle,
  busy,
  save,
}: {
  thread: Thread
  projectTitle: string
  copyOnly?: boolean
  busy: boolean
  save: (text: string, copyTitle?: string) => void
}) {
  const [text, setText] = useState(copyOnly ? '' : thread.jobDescription ?? '')
  const [copy, setCopy] = useState(copyOnly || !thread.jobDescription)
  const [title, setTitle] = useState<string>()
  const heading = text
    .trim()
    .split('\n', 1)[0]
    .replace(/^(?:job title|position|role):\s*/i, '')
    .trim()
  const suffix = heading && heading.length <= 48 && !/[.!?]$/.test(heading) ? heading : 'Job'
  const name = title ?? projectTitle.slice(0, 69 - suffix.length).trimEnd() + ' · ' + suffix
  const remaining = 12000 - text.length
  return (
    <>
      <p>
        {copyOnly ? 'We’ll make a copy of “' + projectTitle + '” for this job. Your original stays the same.' : 'Kimi can help you see how your experience matches the job.'} When you send a message, Kimi will see this job description too.
      </p>
      <label>
        Job description
        <textarea
          rows={copy ? 5 : 8}
          autoFocus
          disabled={busy}
          value={text}
          placeholder="Paste the role and requirements here…"
          aria-invalid={remaining < 0}
          aria-describedby="target-length"
          onChange={(event) => setText(event.currentTarget.value)}
        />
      </label>
      <small id="target-length" role={remaining < 0 ? 'alert' : undefined}>
        {remaining < 0
          ? 'Shorten the posting by ' + (-remaining).toLocaleString() + ' characters.'
          : text.length.toLocaleString() + ' / 12,000 characters'}
      </small>
      {!copyOnly && <label className="image-choice">
        <input
          type="checkbox"
          checked={copy}
          disabled={busy}
          onChange={(e) => setCopy(e.target.checked)}
        />
        <span>
          Make a copy for this job
          <small>
            Start a new chat with a copy of your saved résumé. Your original stays the same.
          </small>
        </span>
      </label>}
      {copy ? (
        <label>
          Name for this copy
          <input
            value={name}
            maxLength={72}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
      ) : (
        thread.jobDescription && (
          <p className="job-note">
            If you change or remove the job description, Kimi will start fresh. You can still read your earlier messages here.
          </p>
        )
      )}
      <div className="row job-actions">
        {!copy && thread.jobDescription && (
          <button className="quiet" disabled={busy} onClick={() => save('')}>
            <Trash2 /> Remove
          </button>
        )}
        <span className="grow" />
        <button
          className="primary"
          disabled={
            busy ||
            remaining < 0 ||
            !text.trim() ||
            (copy ? !name.trim() : text.trim() === thread.jobDescription)
          }
          onClick={() => save(text.trim(), copy ? name.trim() : undefined)}
        >
          <BriefcaseBusiness />{' '}
          {copy ? 'Create copy' : thread.jobDescription ? 'Save changes' : 'Attach to chat'}
        </button>
      </div>
    </>
  )
}
