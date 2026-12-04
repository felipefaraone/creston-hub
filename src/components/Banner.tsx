import type { ReactNode } from 'react';
import { Icon, type IconKey } from './Icon.tsx';

/* A banner above the day (prototype `.banner`): something that needs her attention today. */
export function Banner({
  icon,
  title,
  children,
  label,
}: {
  icon: IconKey;
  title: string;
  children?: ReactNode;
  label?: string;
}) {
  return (
    <section
      aria-label={label ?? title}
      className="mt-[10px] flex items-start gap-3 rounded-banner border border-l-[3px] border-rule border-l-green bg-paper px-[15px] py-[13px]"
    >
      <span className="flex-none pt-px text-mute">
        <Icon n={icon} size={19} />
      </span>
      <div className="min-w-0 flex-1">
        <span className="block text-t3 font-semibold tracking-[-0.012em]">{title}</span>
        {children}
      </div>
    </section>
  );
}

export function BannerText({ children }: { children: ReactNode }) {
  return <span className="mt-[3px] block text-t4 leading-[1.45] text-mute">{children}</span>;
}
