import type { Me } from '../auth/me.ts';

/* The colour behind her initials: her corridor for a resident, the account kind for everyone else
   (prototype `ACCT_COLOUR`). */
const AVATAR: Record<Me['kind'], string> = {
  resident: 'var(--color-ink)',
  admin: 'var(--color-ink)',
  housekeeping: 'var(--color-housekeeping)',
  cook: 'var(--color-green-mid)',
  committee: 'var(--color-blue)',
};

export function avatarColour(me: Me): string {
  if (me.kind === 'resident' && me.corridor) return `var(--color-${me.corridor.colour})`;
  return AVATAR[me.kind];
}
