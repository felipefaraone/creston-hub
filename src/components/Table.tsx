import type { ReactNode } from 'react';

/* A table, ported from the prototype's `.tw table` (003 §6: muted small caps header, regular
   weight body, right aligned numbers).

   No table scrolls sideways (Felipe, 13 Dec 2026; replaces R6 of change record 007). On a
   phone a table is not squeezed either: the screen passes `phone`, the same records as rows
   (name first, the rest on one line under it, a status only when it is not the usual one),
   and the table itself shows once it has 600px. */
export function Table({
  label,
  head,
  phone,
  children,
}: {
  label: string;
  head: (string | { text: string; right?: boolean })[];
  /** The same records as rows, shown instead of the table below tablet width. */
  phone?: ReactNode;
  children: ReactNode;
}) {
  return (
    // Decided by the room the table has, not the screen: a sidebar or a sheet can squeeze it too.
    <div className="@container">
      {phone && (
        <div data-table-phone={label} className="overflow-hidden rounded-card border border-rule bg-paper @min-[600px]:hidden">
          {phone}
        </div>
      )}
      <div
        className={`overflow-x-auto rounded-card border border-rule bg-paper ${phone ? '@max-[600px]:hidden' : ''}`}
      >
        <table
          aria-label={label}
          className="w-full border-collapse [&_td]:border-b [&_td]:border-line [&_td]:px-[15px] [&_td]:py-3 [&_td]:align-top [&_td]:text-t4 [&_tr:last-child_td]:border-b-0"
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
