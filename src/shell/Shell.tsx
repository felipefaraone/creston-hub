import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import crest from '../assets/crest.png';
import { Icon } from '../components/Icon.tsx';
import { ToastProvider } from '../components/Toast.tsx';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import type { Me } from '../auth/me.ts';
import { Face } from '../components/Face.tsx';
import type { ScreenProps } from '../screens/registry.ts';
import { KIND_LABEL, tabForPath, visibleTabs, type Tab } from './tabs.ts';
import { navigate, usePath } from './route.ts';
import { useUnread } from '../screens/useUnread.ts';
import { avatarColour } from './avatar.ts';
import { BellPanel } from './BellPanel.tsx';

/* The frame around every screen, ported from prototype v4.2 (`App`, CSS .shell .side .top .tabs).
   Phone and tablet: a top bar with the crest and her avatar, tabs along the bottom.
   Computer (920px and wider): a side bar with the crest, the tabs and her account card.
   The prototype's account switcher was a demo device; here the menu holds who she is, Settings
   and Sign out. The bell sits top right on every size of screen (Felipe, 5 Dec 2026): in the top
   bar on a phone, in the top right corner of the page on a computer. */

/** Under her name: her corridor for a resident, the account kind for everyone else. */
function subline(me: Me): string {
  if (me.kind === 'resident') return me.corridor?.name ?? KIND_LABEL.resident;
  if (me.kind === 'committee') return 'One shared login';
  return KIND_LABEL[me.kind];
}

function Avatar({ me, size = 32 }: { me: Me; size?: number }) {
  return (
    <Face
      name={me.fullName}
      path={me.photoPath}
      colour={avatarColour(me)}
      size={size}
      label={me.kind === 'committee' ? 'HC' : undefined}
    />
  );
}

/** The crest and name. Tapping it goes home: her first tab (Felipe, 6 Dec). */
function Lockup({ big, home }: { big?: boolean; home: () => void }) {
  return (
    <button
      type="button"
      aria-label="Creston Hub, home"
      onClick={home}
      className={`flex cursor-pointer items-center border-0 bg-transparent p-0 text-left font-bold tracking-[-0.03em] text-ink text-t2 ${big ? 'gap-[10px]' : 'gap-[9px]'}`}
    >
      <img src={crest} alt="" className={`block w-auto ${big ? 'h-[34px]' : 'h-[30px]'}`} />
      <span>
        Creston <span className="font-medium text-faint">Hub</span>
      </span>
    </button>
  );
}

function AccountMenu({
  me,
  onSignOut,
  onClose,
  onProfile,
}: {
  me: Me;
  onSignOut: () => void;
  onClose: () => void;
  onProfile?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden />
      <div
        role="menu"
        aria-label="Account"
        className="fixed top-16 right-[14px] z-50 min-w-[250px] rounded-card border border-rule bg-paper p-[6px] shadow-menu desktop:top-auto desktop:right-auto desktop:bottom-[80px] desktop:left-3 desktop:w-[238px]"
      >
        <div className="flex min-h-[46px] items-center gap-[10px] px-[10px] py-2">
          <Avatar me={me} />
          <span className="min-w-0">
            <b className="block truncate text-t4 font-semibold">{me.fullName}</b>
            <em className="block font-mono text-t5 text-mute not-italic">{subline(me)}</em>
          </span>
        </div>
        <div className="mx-2 my-1 h-px bg-rule" />
        {onProfile && (
          <button
            type="button"
            role="menuitem"
            aria-label="Settings"
            className="flex min-h-[46px] w-full flex-col justify-center rounded-chip border-0 bg-transparent px-[10px] py-2 text-left hover:bg-wash"
            onClick={() => {
              onClose();
              onProfile();
            }}
          >
            <b className="block text-t4 font-semibold">Settings</b>
            <em className="block font-mono text-t5 text-mute not-italic">Your details, notifications</em>
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          className="flex min-h-[46px] w-full items-center rounded-chip border-0 bg-transparent px-[10px] text-left text-t4 font-semibold hover:bg-wash"
          onClick={onSignOut}
        >
          Sign out
        </button>
      </div>
    </>
  );
}

type ShellProps = {
  client: SupabaseClient;
  me: Me;
  screens: Record<string, ComponentType<ScreenProps>>;
  onSignOut: () => void;
  /** Shown when none of her screens exist yet. */
  fallback: ReactNode;
  /** Shown above the screen, such as the install card. */
  top?: ReactNode;
  /** The notifications screen, at /notifications, reached from the bell. */
  notifications?: ComponentType<ScreenProps>;
  /** Her settings, at /settings, reached from the account menu. */
  profile?: ComponentType<ScreenProps>;
};

export function Shell({ client, me, screens, onSignOut, fallback, top, notifications, profile }: ShellProps) {
  const tabs = visibleTabs(me.kind, new Set(Object.keys(screens)));
  const path = usePath();
  const first = path.replace(/^\/+/, '').split('/')[0];
  const onNotes = !!notifications && first === 'notifications';
  const onProfile = !!profile && (first === 'settings' || first === 'profile');
  const current: Tab | null = onNotes || onProfile ? null : (tabForPath(tabs, path) ?? tabs[0] ?? null);
  const [menu, setMenu] = useState(false);
  const unread = useUnread(client, path);

  // The settings screen was first built at /profile; old links land on the new address.
  useEffect(() => {
    if (profile && first === 'profile') navigate('/settings', { replace: true });
  }, [profile, first]);

  // An address that is not one of her tabs opens her first tab, without a history entry.
  useEffect(() => {
    if (current && tabForPath(tabs, path) === null) navigate(`/${current.key}`, { replace: true });
  }, [current, tabs, path]);

  const Screen = onNotes
    ? notifications
    : onProfile
      ? profile
      : current
        ? screens[`${me.kind}:${current.key}`]
        : undefined;
  // The panel belongs to the screen it was opened on: moving to another screen closes it.
  const [panelOn, setPanelOn] = useState<string | null>(null);
  const panel = panelOn === path;
  const setPanel = (f: (open: boolean) => boolean) => setPanelOn(f(panel) ? path : null);
  const closePanel = useCallback(() => setPanelOn(null), []);
  const bell = notifications && (
    <button
      type="button"
      data-bell
      aria-expanded={panel}
      aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
      aria-current={onNotes ? 'page' : undefined}
      className={`relative grid size-tap flex-none place-items-center rounded-box border ${
        onNotes ? 'border-green-soft bg-green-soft text-green' : 'border-rule bg-paper text-body'
      }`}
      onClick={() => {
        // A panel under the bell on a computer; the page itself on a phone.
        if (window.matchMedia('(min-width: 920px)').matches) setPanel((p) => !p);
        else navigate('/notifications');
      }}
    >
      <Icon n="bell" size={19} />
      {unread > 0 && (
        <span
          aria-hidden
          className="absolute top-[3px] right-[3px] grid h-[17px] min-w-[17px] place-items-center rounded-[9px] bg-green px-1 font-mono text-[9.5px] leading-none font-semibold text-on-ink"
        >
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  );
  const home = () => tabs[0] && navigate(`/${tabs[0].key}`);
  const wide = me.kind !== 'resident';
  const go = (t: Tab) => navigate(`/${t.key}`);
  const navItem = (t: Tab) => {
    const on = current?.key === t.key;
    return (
      <button
        key={t.key}
        type="button"
        aria-current={on ? 'page' : undefined}
        className={`relative flex min-h-[42px] w-full items-center gap-[11px] rounded-chip border-0 px-[11px] py-[9px] text-left text-t4 ${
          on ? 'bg-green-soft font-semibold text-green' : 'bg-transparent font-medium text-body hover:bg-wash'
        }`}
        onClick={() => go(t)}
      >
        <Icon n={t.icon} size={17} /> {t.label}
      </button>
    );
  };

  return (
    <ToastProvider>
      <div className="flex min-h-dvh flex-col desktop:flex-row">
        <aside
          aria-label="Side bar"
          className="sticky top-0 hidden h-dvh w-side flex-none flex-col border-r border-rule bg-paper px-3 pt-5 pb-[14px] desktop:flex print:hidden"
        >
          <div className="px-2 pb-5">
            <Lockup big home={home} />
          </div>
          <nav aria-label="Main">
            <div className="flex flex-col gap-[3px]">{tabs.slice(0, 2).map(navItem)}</div>
            {tabs.length > 2 && <div className="mx-2 my-3 h-px bg-rule" />}
            <div className="flex flex-col gap-[3px]">{tabs.slice(2).map(navItem)}</div>
          </nav>
          <button
            type="button"
            aria-label="Account"
            className="mt-auto flex min-h-[54px] w-full items-center gap-[10px] rounded-box border border-rule bg-paper px-[10px] py-2 text-left hover:bg-wash"
            onClick={() => setMenu((m) => !m)}
          >
            <Avatar me={me} />
            <span className="min-w-0">
              <b className="block truncate text-t4 font-semibold">{me.fullName}</b>
              <em className="mt-px block font-mono text-t5 text-mute not-italic">{subline(me)}</em>
            </span>
          </button>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex items-center gap-[10px] border-b border-rule bg-paper px-[14px] py-[9px] desktop:hidden print:hidden">
            <Lockup home={home} />
            <div className="flex-1" />
            {bell}
            <button
              type="button"
              aria-label="Account"
              className="flex h-tap flex-none items-center rounded-full border border-rule bg-paper px-[6px] py-[5px]"
              onClick={() => setMenu((m) => !m)}
            >
              <Avatar me={me} />
            </button>
          </header>

          {menu && (
            <AccountMenu
              me={me}
              onSignOut={onSignOut}
              onClose={() => setMenu(false)}
              onProfile={profile ? () => navigate('/settings') : undefined}
            />
          )}

          <main
            className={`relative flex-1 px-4 pt-[18px] desktop:px-10 desktop:pt-8 desktop:pb-[60px] ${
              tabs.length > 0 ? 'pb-[calc(88px+env(safe-area-inset-bottom))]' : 'pb-10'
            }`}
          >
            {bell && (
              <div className="absolute top-6 right-10 z-40 hidden desktop:block print:hidden">
                {bell}
                {panel && <BellPanel client={client} onClose={closePanel} />}
              </div>
            )}
            <div className={`mx-auto ${wide ? 'max-w-col-wide' : 'max-w-col'}`}>
              {top && <div className="mb-6 empty:hidden *:mt-0">{top}</div>}
              <ErrorBoundary resetKey={path}>
                {Screen ? <Screen client={client} me={me} /> : fallback}
              </ErrorBoundary>
            </div>
          </main>
        </div>

        {tabs.length > 0 && (
          <nav
            aria-label="Tabs"
            className="fixed inset-x-0 bottom-0 z-20 flex border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] desktop:hidden print:hidden"
          >
            {tabs.map((t) => {
              const on = current?.key === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-current={on ? 'page' : undefined}
                  className={`flex min-h-row flex-1 flex-col items-center gap-[3px] border-0 bg-transparent px-[2px] pt-2 pb-[9px] text-t6 font-medium ${
                    on ? 'text-green' : 'text-mute'
                  }`}
                  onClick={() => go(t)}
                >
                  <Icon n={t.icon} size={19} />
                  {t.label}
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </ToastProvider>
  );
}
