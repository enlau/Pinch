import { useState, type FormEvent } from 'react'
import { Braces, LoaderCircle, LockKeyhole } from 'lucide-react'
import type { createAuthApi } from '../application/auth-api'
import type { AuthUser } from '../model/useAuthStore'

type AuthApi = ReturnType<typeof createAuthApi>
type Mode = 'login' | 'register'

export function AuthModal({
  api,
  onAuthenticated,
  draftSnapshot,
}: {
  api: AuthApi
  onAuthenticated(user: AuthUser, token?: string): void
  draftSnapshot(): unknown
}) {
  const [mode, setMode] = useState<Mode>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<Record<string, string[]>>({})

  const switchMode = (next: Mode) => {
    setMode(next)
    setMessage('')
    setErrors({})
    setPassword('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage('')
    setErrors({})
    let result: Awaited<ReturnType<AuthApi['login']>>
    try {
      result =
        mode === 'register'
          ? await api.register(name.trim(), email.trim(), password, draftSnapshot())
          : await api.login(email.trim(), password)
    } catch {
      setBusy(false)
      setMessage('Could not initialize the secure session. Check the API connection and try again.')
      return
    }
    setBusy(false)
    if (result.ok) {
      onAuthenticated(result.value.data.user, result.value.data.token)
      return
    }
    if (result.error.kind === 'http' && result.error.problem?.errors)
      setErrors(result.error.problem.errors)
    else setMessage(result.error.message)
  }

  const fieldClass =
    'h-10 w-full rounded-md border border-line bg-canvas px-3 text-sm text-ink placeholder:text-subtle outline-none transition-colors duration-100 focus:border-primary focus:outline-2 focus:outline-offset-2 focus:outline-primary'
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#010409]/95 px-4 py-8 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-heading"
        className="w-full max-w-[420px] overflow-hidden rounded-md border border-line bg-surface text-ink"
      >
        <div className="border-b border-line px-7 pb-6 pt-7">
          <div className="flex items-center justify-between">
            <span className="inline-flex size-9 items-center justify-center rounded-md border border-line bg-canvas text-[#f78166]">
              <Braces size={20} strokeWidth={1.8} />
            </span>
            <span className="flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-[10px] tracking-[0.08em] text-muted">
              <LockKeyhole size={11} /> PRIVATE WORKSPACE
            </span>
          </div>
          <p className="mt-6 font-mono text-[11px] tracking-[0.16em] text-muted">PINCH / STUDIO</p>
          <h1 id="auth-heading" className="mt-2 text-[24px] font-semibold tracking-[-0.02em]">
            {mode === 'login' ? 'Welcome back.' : 'Make space for your APIs.'}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            {mode === 'login'
              ? 'Sign in to reach your requests, collections, and environments.'
              : 'Create your account and start with a private personal workspace.'}
          </p>
        </div>
        <div className="px-7 pb-7 pt-6">
          <div
            className="mb-6 grid grid-cols-2 rounded-md border border-line bg-canvas p-1"
            role="tablist"
            aria-label="Account access"
          >
            {(['login', 'register'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={mode === option}
                className={`h-8 rounded-[4px] text-xs font-medium transition-colors duration-100 ${mode === option ? 'border border-line bg-overlay text-ink' : 'text-muted hover:text-ink'}`}
                onClick={() => switchMode(option)}
              >
                {option === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            ))}
          </div>
          <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4" noValidate>
            {mode === 'register' && (
              <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
                Name
                <input
                  autoFocus
                  className={fieldClass}
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Your name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={Boolean(errors.name)}
                />
                {errors.name && (
                  <span className="text-xs font-normal text-danger" role="alert">
                    {errors.name[0]}
                  </span>
                )}
              </label>
            )}
            <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
              Email
              <input
                autoFocus={mode === 'login'}
                className={fieldClass}
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={Boolean(errors.email)}
              />
              {errors.email && (
                <span className="text-xs font-normal text-danger" role="alert">
                  {errors.email[0]}
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
              Password
              <input
                className={fieldClass}
                name="password"
                type="password"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={Boolean(errors.password)}
              />
              {errors.password && (
                <span className="text-xs font-normal text-danger" role="alert">
                  {errors.password[0]}
                </span>
              )}
            </label>
            {message && (
              <p
                className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
                role="alert"
              >
                {message}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="mt-2 flex h-10 items-center justify-center gap-2 rounded-md bg-positive px-5 text-sm font-medium text-white transition-colors duration-100 hover:bg-positive-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
            >
              {busy && <LoaderCircle size={15} className="animate-spin" />}
              {busy ? 'Connecting…' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
          <p className="mt-5 text-center text-xs text-muted">
            {mode === 'login' ? 'New to Pinch?' : 'Already have an account?'}{' '}
            <button
              type="button"
              className="font-medium text-link hover:underline"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            >
              {mode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
        </div>
      </section>
    </div>
  )
}
