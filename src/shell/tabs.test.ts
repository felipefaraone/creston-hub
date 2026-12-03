import { describe, expect, it } from 'vitest';
import { ALL_TABS, tabForPath, visibleTabs } from './tabs.ts';
import { calledName, initials, plainName } from '../auth/me.ts';

describe('tabs per account kind', () => {
  it('each kind has the tabs of prototype v4.2, in its order', () => {
    const labels = Object.fromEntries(
      Object.entries(ALL_TABS).map(([kind, tabs]) => [kind, tabs.map((t) => t.label)]),
    );
    expect(labels).toEqual({
      resident: ['Today', 'Diary', 'Meals', 'House', 'Help'],
      housekeeping: ['Meals', 'Requests', 'House care', 'Calendar', 'Residents'],
      cook: ['Today', 'This week', 'Calendar'],
      committee: ['Events', 'Board', 'Google Calendar'],
      admin: ['Overview', 'Requests', 'Schedule', 'House'],
    });
  });

  it('a tab whose screen is not built yet is hidden, never shown empty (G3)', () => {
    const built = new Set(['resident:meals', 'resident:today', 'cook:week']);
    expect(visibleTabs('resident', built).map((t) => t.key)).toEqual(['today', 'meals']);
    expect(visibleTabs('cook', built).map((t) => t.key)).toEqual(['week']);
    expect(visibleTabs('admin', built)).toEqual([]);
  });

  it("another kind's screen never adds a tab", () => {
    expect(visibleTabs('housekeeping', new Set(['resident:meals']))).toEqual([]);
  });

  it('an address opens its tab; anything else opens none (the shell then uses the first tab)', () => {
    const tabs = ALL_TABS.resident;
    expect(tabForPath(tabs, '/meals')?.key).toBe('meals');
    expect(tabForPath(tabs, '/meals/2027-03-03')?.key).toBe('meals');
    expect(tabForPath(tabs, '/')).toBeNull();
    expect(tabForPath(tabs, '/requests')).toBeNull();
  });
});

describe('names in the shell', () => {
  it('titles are left out of names and initials', () => {
    expect(plainName('Fr John Paul Hinojosa')).toBe('John Paul Hinojosa');
    expect(initials('Dr Ana Test')).toBe('AT');
    expect(initials('Bea')).toBe('B');
  });

  it('a greeting uses her nickname, else her first name', () => {
    expect(calledName({ fullName: 'Ana Maria Test', nickname: null })).toBe('Ana');
    expect(calledName({ fullName: 'Ana Maria Test', nickname: 'Annie' })).toBe('Annie');
    expect(calledName({ fullName: 'Ana Maria Test', nickname: '  ' })).toBe('Ana');
  });
});
