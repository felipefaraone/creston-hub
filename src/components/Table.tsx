import type { ReactNode } from 'react';

/* A table, ported from the prototype's `.tw table` (003 §6: muted small caps header, regular
   weight body, right aligned numbers). On a phone it scrolls sideways inside its own frame
   rather than squeezing its columns. */
export function Table({
  label,
  head,
  children,
}: {
  label: string;
  head: (string | { text: string; right?: boolean })[];
  children: ReactNode;
}) {
  return (
    // Office tables may scroll sideways on a phone: the office works on a computer [A] (change
    // record 007, R6). Marked so the copy check lets them be.
    <div data-free className="overflow-x-auto rounded-card border border-rule bg-paper">
      <table
        aria-label={label}
        className="w-full min-w-[540px] border-collapse [&_td]:border-b [&_td]:border-line [&_td]:px-[15px] [&_td]:py-3 [&_td]:align-top [&_td]:text-t4 [&_tr:last-child_td]:border-b-0"
      >
        <thead>
          <tr>
            {head.map((h) => {
              const text = typeof h === 'string' ? h : h.text;
              return (
                <th
                  key={text}
                  scope="col"
                  className={`border-b border-rule px-[15px] py-[11px] font-mono text-t6 font-medium tracking-[0.08em] whitespace-nowrap text-mute uppercase ${
                    typeof h !== 'string' && h.right ? 'text-right' : 'text-left'
                  }`}
                >
                  {text}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A small status word in a table or a row (.pill): green for here, plain for gone, amber for waiting. */
export function Pill({ tone, children }: { tone: 'g' | 'n' | 'w'; children: ReactNode }) {
  const look =
    tone === 'g' ? 'bg-ok-bg text-ok' : tone === 'w' ? 'bg-warn-bg text-warn' : 'bg-line text-body';
  return (
    <span
      className={`inline-flex items-center rounded-full px-[9px] py-[3px] font-mono text-t5 font-semibold whitespace-nowrap ${look}`}
    >
      {children}
    </span>
  );
}

/** Number tiles in one joined block (.tiles): the count, then what it counts. */
export function Tiles({ items }: { items: [number, string][] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-px overflow-hidden rounded-card border border-rule bg-rule">
      {items.map(([n, l]) => (
        <div key={l} className="bg-paper px-[14px] py-[13px]">
          <div className="font-mono text-[26px] leading-none font-semibold tracking-[-0.03em]">{n}</div>
          <div className="mt-[5px] text-t5 leading-[1.35] text-mute">{l}</div>
        </div>
      ))}
    </div>
  );
}
