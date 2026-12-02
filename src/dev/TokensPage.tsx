import { useState, type ReactNode } from 'react';
import { Card, Row } from '../components/Row.tsx';
import { Group } from '../components/Group.tsx';

/* DISPOSABLE. A reference page for checking the design tokens and the first two components
   against prototype v4.2. Deleted when the Today screen arrives in M2. All copy is invented. */

const COLOURS: { group: string; names: string[] }[] = [
  {
    group: 'Core, from the prototype',
    names: [
      'green',
      'green-soft',
      'green-mid',
      'ink',
      'body',
      'mute',
      'faint',
      'paper',
      'wash',
      'rule',
      'line',
    ],
  },
  { group: 'Corridors', names: ['yellow', 'red', 'blue'] },
  {
    group: 'Status',
    names: ['ok', 'ok-bg', 'ok-line', 'warn', 'warn-bg', 'warn-line', 'no-bg', 'no-line', 'field-error'],
  },
  {
    group: 'Named from the prototype',
    names: ['green-line', 'cake', 'housekeeping', 'on-ink', 'crop', 'scrim', 'crop-mask'],
  },
];
const TEXT = ['t1', 't2', 't3', 't4', 't5', 't6', 'count'];
const RADII = ['mark', 'chip', 'control', 'box', 'banner', 'card', 'window', 'sheet'];
const SIZES = ['act', 'window', 'side', 'col', 'col-wide', 'tap', 'tap-sm', 'row', 'gin', 'gout'];

function useCssVar(name: string) {
  // Styles are bundled and applied before React renders, so the value can be read directly.
  const [value] = useState(() => getComputedStyle(document.documentElement).getPropertyValue(name).trim());
  return value;
}

function Swatch({ name }: { name: string }) {
  const value = useCssVar(`--color-${name}`);
  return (
    <div className="flex items-center gap-3 border-b border-line px-[15px] py-[10px] last:border-b-0">
      <span
        className="size-8 flex-none rounded-chip border border-rule"
        style={{ background: `var(--color-${name})` }}
      />
      <span className="min-w-0 flex-1 text-t4 font-semibold">{name}</span>
      <span className="font-mono text-t5 text-mute">{value}</span>
    </div>
  );
}

function Value({ prefix, name, children }: { prefix: string; name: string; children?: ReactNode }) {
  const value = useCssVar(`--${prefix}-${name}`);
  return (
    <div className="flex items-center gap-3 border-b border-line px-[15px] py-[10px] last:border-b-0">
      <span className="w-24 flex-none font-mono text-t5 text-mute">{name}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <span className="max-w-[40%] flex-none truncate text-right font-mono text-t5 text-mute" title={value}>
        {value}
      </span>
    </div>
  );
}

const smallButton =
  'inline-flex min-h-tap-sm items-center justify-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold whitespace-nowrap text-body';
const statusWaiting =
  'inline-flex min-h-tap-sm items-center justify-center rounded-control border border-warn-line bg-warn-bg px-[13px] text-t4 font-semibold whitespace-nowrap text-warn';
const statusDone =
  'inline-flex min-h-tap-sm items-center justify-center rounded-control border border-ok-line bg-ok-bg px-[13px] text-t4 font-semibold whitespace-nowrap text-ok';

export default function TokensPage() {
  return (
    <main className="mx-auto max-w-col px-4 pt-[18px] pb-16 desktop:pt-8">
      <p className="m-0 font-mono text-t6 font-medium tracking-[0.1em] text-mute uppercase">
        Build reference
      </p>
      <h1 className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">
        Creston Hub tokens
      </h1>
      <p className="m-0 text-t4 text-body">
        Design tokens and the first components, for checking against prototype v4.2. Invented copy. This page
        is removed before launch.
      </p>

      <Group title="Rows" action="A text link">
        <Card>
          <Row
            stripe="var(--color-green)"
            title="Formal dinner moved to Thursday"
            subtitle="Dress code is smart casual. Grace at six."
            meta="2 Dec"
            onClick={() => {}}
          />
          <Row
            at="10:00"
            title="Reception"
            subtitle="Front desk, one hour"
            action={<button className={smallButton}>Ask for cover</button>}
          />
          <Row
            title="Swap for night phone"
            subtitle="Nobody has picked it up yet"
            action={<span className={statusWaiting}>Looking</span>}
            onClick={() => {}}
          />
          <Row
            title="Kitchen tap is dripping"
            subtitle="Housekeeping replied"
            action={<span className={statusDone}>Done</span>}
            onClick={() => {}}
          />
          <Row
            stripe="var(--color-cake)"
            title="Birthday on Saturday"
            subtitle="Nobody on the cake yet"
            chevron
            onClick={() => {}}
          />
        </Card>
      </Group>

      {COLOURS.map((g) => (
        <Group key={g.group} title={g.group}>
          <Card>
            {g.names.map((n) => (
              <Swatch key={n} name={n} />
            ))}
          </Card>
        </Group>
      ))}

      <Group title="Text sizes">
        <Card>
          {TEXT.map((t) => (
            <Value key={t} prefix="text" name={t}>
              <span style={{ fontSize: `var(--text-${t})` }} className="block truncate leading-[1.2]">
                Dinner at six
              </span>
            </Value>
          ))}
          <Value prefix="font" name="sans">
            <span className="font-sans text-t3 font-semibold">Instrument Sans 600</span>
          </Value>
          <Value prefix="font" name="mono">
            <span className="font-mono text-t4 font-semibold">Spline Sans Mono 10:30</span>
          </Value>
        </Card>
      </Group>

      <Group title="Corner radii">
        <Card>
          {RADII.map((r) => (
            <Value key={r} prefix="radius" name={r}>
              <span
                className="block h-8 w-16 border border-ink bg-wash"
                style={{ borderRadius: `var(--radius-${r})` }}
              />
            </Value>
          ))}
        </Card>
      </Group>

      <Group title="Sizes">
        <Card>
          {SIZES.map((s) => (
            <Value key={s} prefix="spacing" name={s} />
          ))}
        </Card>
      </Group>
    </main>
  );
}
