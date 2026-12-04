import type { Request, RequestKind, RequestStatus } from './data.ts';

/* Words for requests on screen. */

export const KIND_LABEL: Record<RequestKind, string> = {
  cover: 'cover',
  car: 'the car',
  broken: 'something broken',
  guest: 'a guest',
  meal_feedback: 'a meal',
  message: 'a message',
  other: 'something else',
};

export const STATUS_WORD: Record<RequestStatus, string> = {
  open: 'Waiting',
  offered: 'Offered',
  claimed: 'Taken on',
  done: 'Done',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
};

export const isClosed = (r: Pick<Request, 'status'>) =>
  r.status === 'done' || r.status === 'declined' || r.status === 'withdrawn';

/** "2:30pm" today, "Tue 17 Feb" otherwise, by the college clock. */
export function whenWords(at: string, zone: string, now: Date = new Date()): string {
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(d);
  const t = new Date(at);
  if (Number.isNaN(t.getTime())) return 'just now';
  if (day(t) === day(now)) {
    return new Intl.DateTimeFormat('en-AU', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
      .format(t)
      .replace(/\s/g, '')
      .toLowerCase();
  }
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(t)
    .replace(',', '');
}
