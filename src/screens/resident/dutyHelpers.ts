import type { Me } from '../../auth/me.ts';
import type { Duty, House, Request } from '../duties/data.ts';

const CORRIDOR: Record<string, string> = {
  yellow: 'var(--color-yellow)',
  red: 'var(--color-red)',
  blue: 'var(--color-blue)',
};
export const stripeFor = (me: Me) => (me.corridor ? CORRIDOR[me.corridor.colour] : 'var(--color-green)');

export const LIVE: Request['status'][] = ['open', 'offered', 'claimed'];

/** Her cover request for this duty that is still running, if any. */
export function coverFor(h: House, duty: Duty, accountId: string): Request | undefined {
  return h.requests.find(
    (r) => r.kind === 'cover' && r.assignment_id === duty.id && r.created_by === accountId && LIVE.includes(r.status),
  );
}

