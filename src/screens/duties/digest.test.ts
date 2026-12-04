import { describe, expect, it } from 'vitest';
import { digestText, whatsAppLink } from './digest.ts';

const types = [
  { id: 't1', key: 'reception', name: 'Reception', confirmed_by: 'admin' as const, sort: 1 },
  { id: 't2', key: 'night_phone', name: 'Night phone', confirmed_by: 'admin' as const, sort: 2 },
  { id: 't3', key: 'cake', name: 'Birthday cake', confirmed_by: 'admin' as const, sort: 3 },
];
const people = [
  { id: 'a', full_name: 'Ana Silva', nickname: null, active: true },
  { id: 'b', full_name: 'Bea Costa', nickname: null, active: true },
  { id: 'c', full_name: 'Cleo Park', nickname: null, active: true },
];
const duty = (
  id: string,
  type: string,
  person: string,
  on: string,
  from: string | null,
  to: string | null,
  pub = true,
) => ({
  id,
  duty_type_id: type,
  person_id: person,
  on_date: on,
  starts_at: from,
  ends_at: to,
  published_at: pub ? '2027-03-01T00:00:00Z' : null,
});

describe('digestText', () => {
  it('lists published duties for the day, grouped and in order, names and times only', () => {
    const text = digestText(
      {
        types,
        people,
        duties: [
          duty('3', 't2', 'c', '2027-03-02', null, null),
          duty('2', 't1', 'b', '2027-03-02', '13:00:00', '17:00:00'),
          duty('1', 't1', 'a', '2027-03-02', '09:00:00', '13:00:00'),
        ],
      },
      '2027-03-02',
      'https://hub.example.test',
    );
    expect(text).toBe(
      [
        'Creston duties, Tuesday 2 March',
        '',
        '*Reception*',
        'Ana Silva, 9am to 1pm',
        'Bea Costa, 1pm to 5pm',
        '',
        '*Night phone*',
        'Cleo Park',
        '',
        'Your own day is in Creston Hub: https://hub.example.test',
      ].join('\n'),
    );
  });

  it('leaves out drafts, other days and birthday cakes', () => {
    const text = digestText(
      {
        types,
        people,
        duties: [
          duty('1', 't1', 'a', '2027-03-02', '09:00:00', '13:00:00', false),
          duty('2', 't1', 'b', '2027-03-03', '09:00:00', '13:00:00'),
          duty('3', 't3', 'c', '2027-03-02', null, null),
        ],
      },
      '2027-03-02',
      'https://hub.example.test',
    );
    expect(text).toBeNull();
  });

  it('builds a WhatsApp share link that carries the text', () => {
    expect(whatsAppLink('a b\nc')).toBe('https://wa.me/?text=a%20b%0Ac');
  });
});
