/* The tabs each account kind has, from prototype v4.2 (`App`, `nav`), and which of them are shown.

   G3 (doc 12): a tab whose screen is not built yet is hidden, never shown empty. Screens arrive
   milestone by milestone; `built` lists the ones that exist. Tabs are addresses (/meals, /today),
   so a notification can open a screen directly and the back button works. */

export type Kind = 'resident' | 'admin' | 'housekeeping' | 'cook' | 'committee';

export type IconName =
  'today' | 'meals' | 'events' | 'hand' | 'house' | 'inbox' | 'roster' | 'week' | 'people' | 'grid' | 'bell';

export type Tab = { key: string; label: string; icon: IconName };

/** Every tab per kind, in the prototype's order. The key is also the address: /key. */
export const ALL_TABS: Record<Kind, Tab[]> = {
  resident: [
    { key: 'today', label: 'Today', icon: 'today' },
    { key: 'diary', label: 'Diary', icon: 'events' },
    { key: 'meals', label: 'Meals', icon: 'meals' },
    { key: 'house', label: 'House', icon: 'house' },
    { key: 'help', label: 'Help', icon: 'hand' },
  ],
  housekeeping: [
    { key: 'meals', label: 'Meals', icon: 'meals' },
    { key: 'requests', label: 'Requests', icon: 'inbox' },
    { key: 'house-care', label: 'House care', icon: 'roster' },
    { key: 'calendar', label: 'Calendar', icon: 'events' },
    { key: 'residents', label: 'Residents', icon: 'people' },
  ],
  cook: [
    { key: 'today', label: 'Today', icon: 'today' },
    { key: 'week', label: 'This week', icon: 'week' },
    { key: 'calendar', label: 'Calendar', icon: 'events' },
  ],
  committee: [
    { key: 'events', label: 'Events', icon: 'events' },
    { key: 'board', label: 'Board', icon: 'bell' },
    { key: 'google-calendar', label: 'Google Calendar', icon: 'week' },
  ],
  admin: [
    { key: 'overview', label: 'Overview', icon: 'grid' },
    { key: 'requests', label: 'Requests', icon: 'inbox' },
    { key: 'schedule', label: 'Schedule', icon: 'roster' },
    { key: 'house', label: 'House', icon: 'house' },
  ],
};

export const KIND_LABEL: Record<Kind, string> = {
  resident: 'Resident',
  admin: 'Office',
  housekeeping: 'Housekeeping',
  cook: 'Kitchen',
  committee: 'House Committee',
};

export function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && value in ALL_TABS;
}

/** The tabs she sees: only those whose screen exists (G3), in the prototype's order. */
export function visibleTabs(kind: Kind, built: ReadonlySet<string>): Tab[] {
  return ALL_TABS[kind].filter((t) => built.has(`${kind}:${t.key}`));
}

/** The tab an address opens, or null when the address is not one of hers (then the first tab). */
export function tabForPath(tabs: Tab[], path: string): Tab | null {
  const key = path.replace(/^\/+/, '').split('/')[0] ?? '';
  return tabs.find((t) => t.key === key) ?? null;
}
