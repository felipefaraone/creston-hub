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
 * The invitation check (private.before_user_created) refuses with "not been invited". The screen
 * answers that exactly as it answers an invited email (H18, doc 15 part 3): saying "not invited"
 * would tell anyone typing addresses which ones belong to the college.
 */
export function isNotInvited(message: string | undefined): boolean {
  // Only our own hook's words: anything else is a real failure and is shown as one.
  return (message ?? '').toLowerCase().includes('not been invited');
}

/** Turns what Supabase says into words a resident can act on. */
export function friendlyError(message: string | undefined, step: 'email' | 'code'): string {
  const m = (message ?? '').toLowerCase();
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
