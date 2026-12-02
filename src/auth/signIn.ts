// Plain rules for the sign in screen, kept apart from React so they can be unit tested.

export function normaliseEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function looksLikeEmail(input: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normaliseEmail(input));
}

/** The code Supabase emails is 6 digits. People paste it with spaces; those are dropped. */
export function cleanCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 6);
}

export function isCompleteCode(input: string): boolean {
  return /^\d{6}$/.test(cleanCode(input));
}

/**
 * Turns what Supabase says into words a resident can act on.
 * The invitation check (private.before_user_created) refuses with "not been invited".
 */
export function friendlyError(message: string | undefined, step: 'email' | 'code'): string {
  const m = (message ?? '').toLowerCase();
  if (m.includes('not been invited') || m.includes('signups not allowed') || m.includes('not allowed')) {
    return 'This email has not been invited to Creston Hub. Please ask the office.';
  }
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes')) {
    return 'Too many tries. Wait a minute, then try again.';
  }
  if (step === 'code' && (m.includes('expired') || m.includes('invalid') || m.includes('token'))) {
    return 'That code is wrong or has expired. Check the latest email, or ask for a new code.';
  }
  if (m.includes('fetch') || m.includes('network')) {
    return 'No connection. Check your internet and try again.';
  }
  return 'Something went wrong. Please try again.';
}
