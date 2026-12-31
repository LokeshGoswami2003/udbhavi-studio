import { useEffect, useState } from 'react'
import { ArrowRight, ArrowLeft, LoaderCircle, Mail } from 'lucide-react'
import { api } from './io.ts'
import { Wordmark } from './Home.tsx'
import './signin.css'

export const providerNames = { google: 'Google', github: 'GitHub', linkedin: 'LinkedIn' }
type Provider = keyof typeof providerNames
export type Methods = {
  email: boolean
  localMail: boolean
  restrictedEmail?: boolean
  providers: Provider[]
}

export function SignIn({ methods }: { methods: Methods }) {
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(
    new URLSearchParams(location.search).get('error') === 'account_not_linked'
      ? 'We couldn’t verify a matching email. Check your email with that provider or use another sign-in method.'
      : location.search.includes('signin=retry')
        ? 'Sign-in didn’t finish. Please try again or choose another method.'
        : '',
  )
  const [resendAt, setResendAt] = useState(0)
  const [wait, setWait] = useState(0)
  useEffect(() => {
    document.title = 'Sign in · Udbhavi Studio'
    if (location.search.includes('signin=retry')) history.replaceState(null, '', '/')
  }, [])
  useEffect(() => {
    if (!resendAt) return
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))
      setWait(seconds)
      if (!seconds) setResendAt(0)
    }
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [resendAt])
  async function submit(action: Provider | 'send' | 'verify') {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'send') {
        if (methods.localMail && !email.trim().toLowerCase().endsWith('@example.org'))
          throw new Error('Use an @example.org address for local testing.')
        await api('/auth/code', { email: email.trim() })
        setSent(true)
        setOtp('')
        setWait(60)
        setResendAt(Date.now() + 60000)
      } else if (action === 'verify') {
        await api('/auth/verify', { email: email.trim(), otp })
        location.replace('/')
        return
      } else {
        const { url } = await api<{ url: string }>('/auth/social', { provider: action })
        location.assign(url)
        return
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.')
    }
    setBusy(false)
  }
  const button = (p: Provider) => (
    <button key={p} className="outline" disabled={busy} onClick={() => submit(p)}>
      Continue with {providerNames[p]}
    </button>
  )
  const extra = methods.providers.filter((p) => p !== 'google')
  return (
    <main className="sign-in">
      <section aria-labelledby="sign-in-title">
        <Wordmark />
        {location.hostname === 'stage.udbhavi.in' && (
          <small>
            This is the test site. Use sample details here. For your own résumé, go to{' '}
            <a href="https://udbhavi.in/">udbhavi.in</a>.
          </small>
        )}
        <h1 id="sign-in-title">{sent ? 'Check your email' : 'Welcome to Studio'}</h1>
        <p>
          {sent ? (
            <>
              Enter the latest six-digit code sent to <strong>{email}</strong>. It expires in five
              minutes.
            </>
          ) : (
            'Sign in or create your account to start building your résumé.'
          )}
        </p>
        {!sent && methods.providers.includes('google') && (
          <>
            {button('google')}
            {methods.email && <div className="or">or</div>}
          </>
        )}
        {methods.email && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit(sent ? 'verify' : 'send')
            }}
          >
            {sent ? (
              <label>
                Sign-in code
                <input
                  key="otp"
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  required
                  disabled={busy}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </label>
            ) : (
              <label>
                Email address
                <input
                  key="email"
                  type="email"
                  disabled={busy}
                  placeholder={methods.localMail ? 'you@example.org' : 'you@example.com'}
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {methods.localMail && !sent && <small>Local testing · Use an @example.org address.</small>}
            {methods.restrictedEmail && !sent && (
              <small>Private staging · Use the approved test email.</small>
            )}
            <button className="primary" disabled={busy}>
              {busy ? <LoaderCircle className="spin" /> : sent ? <ArrowRight /> : <Mail />}
              {sent ? 'Verify and continue' : 'Continue with email'}
            </button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        {sent ? (
          <>
            <div className="code-tools">
              <button
                className="quiet"
                disabled={busy}
                onClick={() => {
                  setSent(false)
                  setOtp('')
                  setError('')
                }}
              >
                <ArrowLeft />
                Change email
              </button>
              <button className="quiet" disabled={busy || !!wait} onClick={() => submit('send')}>
                {wait ? 'Resend in ' + wait + 's' : 'Resend code'}
              </button>
            </div>
            {methods.localMail && (
              <small>
                Local development · Find the code in your home folder under
                .udbhavi-dev/latest-email.txt.
              </small>
            )}
          </>
        ) : (
          extra.length > 0 &&
          (methods.email || methods.providers.includes('google') ? (
            <details>
              <summary>More sign-in options</summary>
              {extra.map(button)}
            </details>
          ) : (
            extra.map(button)
          ))
        )}
        {!sent && methods.providers.length > 0 && (methods.email || methods.providers.length > 1) && (
          <small>Use the same verified email to keep your résumés together.</small>
        )}
      </section>
    </main>
  )
}
