import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  cleanCode,
  friendlyError,
  isCompleteCode,
  isNotInvited,
  looksLikeEmail,
  normaliseEmail,
} from './signIn.ts';

/* Sign in with a 6 digit code sent by email (decision L1, 2 December 2026).
   A code, not a link: on an iPhone the app installed on the home screen keeps its own storage,
   so a link opened from Mail would sign her in to Safari instead of the app.
   Only invited emails get a code (private.before_user_created). */

const RESEND_AFTER_SECONDS = 60;

const field =
  'mt-[6px] block min-h-[46px] w-full rounded-control border border-rule bg-wash px-[13px] py-[11px] text-t3 text-ink outline-none focus-visible:border-ink';
const fieldError = 'border-red bg-field-error';
const primary =
  'inline-flex min-h-tap w-full items-center justify-center rounded-control border border-ink bg-ink px-4 text-t4 font-semibold tracking-[-0.01em] text-on-ink disabled:cursor-default disabled:opacity-30';
const quiet =
  'inline-flex min-h-tap-sm items-center justify-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-body disabled:cursor-default disabled:opacity-30';

export function SignIn({ client, children }: { client: SupabaseClient; children?: ReactNode }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (!looksLikeEmail(email)) {
      setError('Type your full email address, for example ana@example.com.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await client.auth.signInWithOtp({
      email: normaliseEmail(email),
      options: { shouldCreateUser: true, emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (err && !isNotInvited(err.message)) {
      setError(friendlyError(err.message, 'email'));
      return;
    }
    setCode('');
    setStep('code');
    setWait(RESEND_AFTER_SECONDS);
  }

  async function checkCode(e: FormEvent) {
    e.preventDefault();
    if (!isCompleteCode(code)) {
      setError('The code has 6 digits.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await client.auth.verifyOtp({
      email: normaliseEmail(email),
      token: cleanCode(code),
      type: 'email',
    });
    setBusy(false);
    if (err) setError(friendlyError(err.message, 'code'));
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center px-5 py-10">
      <div className="font-mono text-t6 font-medium tracking-[0.1em] text-mute uppercase">Creston Hub</div>

      {step === 'email' ? (
        <form onSubmit={sendCode} noValidate>
          <h1 className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">Sign in</h1>
          <p className="m-0 text-t4 text-body">We will email you a 6 digit code. No password needed.</p>
          <label htmlFor="email" className="mt-4 block text-t4 font-semibold text-body">
            Your email
          </label>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            className={`${field} ${error ? fieldError : ''}`}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? 'sign-in-error' : 'email-hint'}
          />
          {error ? (
            <span id="sign-in-error" role="alert" className="mt-[6px] block text-t5 text-red">
              {error}
            </span>
          ) : (
            <p id="email-hint" className="mt-[7px] mb-0 text-t4 leading-[1.5] text-mute">
              Use the email the office has for you.
            </p>
          )}
          <button type="submit" className={`${primary} mt-5`} disabled={busy || email.trim() === ''}>
            {busy ? 'Sending' : 'Email me a code'}
          </button>
        </form>
      ) : (
        <form onSubmit={checkCode} noValidate>
          <h1 className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">
            Check your email
          </h1>
          <p className="m-0 text-t4 text-body">
            If <span className="font-semibold">{normaliseEmail(email)}</span> is invited to Creston Hub, a 6
            digit code is on its way. It works for 15 minutes.
          </p>
          <label htmlFor="code" className="mt-4 block text-t4 font-semibold text-body">
            Code
          </label>
          <input
            id="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            className={`${field} font-mono tracking-[0.3em] ${error ? fieldError : ''}`}
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
            aria-invalid={!!error}
            aria-describedby={error ? 'sign-in-error' : 'code-hint'}
          />
          {error ? (
            <span id="sign-in-error" role="alert" className="mt-[6px] block text-t5 text-red">
              {error}
            </span>
          ) : (
            <p id="code-hint" className="mt-[7px] mb-0 text-t4 leading-[1.5] text-mute">
              Nothing after a few minutes? Check your junk folder and the email above, or ask the office.
            </p>
          )}
          <button type="submit" className={`${primary} mt-5`} disabled={busy || !isCompleteCode(code)}>
            {busy ? 'Checking' : 'Sign in'}
          </button>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={quiet} disabled={busy || wait > 0} onClick={() => sendCode()}>
              {wait > 0 ? `New code in ${wait}s` : 'Send a new code'}
            </button>
            <button
              type="button"
              className={quiet}
              disabled={busy}
              onClick={() => {
                setStep('email');
                setError(null);
              }}
            >
              Use a different email
            </button>
          </div>
        </form>
      )}
      {children}
    </main>
  );
}
