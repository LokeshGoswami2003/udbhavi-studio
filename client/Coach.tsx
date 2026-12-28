import { Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Coaching } from '../shared/coaching.ts'

export function CoachNote({
  coach,
  active,
  send,
  disabled,
}: {
  coach: Coaching
  active: boolean
  send: (text: string) => void
  disabled: boolean
}) {
  const { step } = coach
  if (!step) return null
  if (!active) return coach.followUp ? null : <p className="past-question">{step.question}</p>
  if (coach.followUp)
    return (
      <div className="coach-links">
        <button disabled={disabled} onClick={() => send('Skip this question')}>
          Skip this question
        </button>
      </div>
    )
  return (
    <section aria-label="Current coaching question" className="coach-focus">
      {step.target.kind !== 'field' && <span className="coach-topic">{step.label}</span>}
      {step.quote && <blockquote>{step.quote}</blockquote>}
      <p>{step.question}</p>
      <div className="coach-links">
        <button disabled={disabled} onClick={() => send('Show me an example')}>
          Show an example
        </button>
        <button disabled={disabled} onClick={() => send('Skip this question')}>
          Skip
        </button>
      </div>
    </section>
  )
}

export function ChatTools({ children, disabled }: { children: ReactNode; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return (
    <div
      className="chat-tools"
      ref={root}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false)
          toggle.current?.focus()
        }
      }}
    >
      <button
        ref={toggle}
        className="icon"
        aria-label="Chat tools"
        title="Chat tools"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <Plus />
      </button>
      {open && (
        <div
          id={id}
          role="group"
          aria-label="Chat tools"
          onClick={(e) => {
            if ((e.target as Element).closest('button')) setOpen(false)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
