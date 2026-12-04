import type { ReactNode } from 'react';
import { Sheet } from './Sheet.tsx';
import { Button, Buttons } from './Controls.tsx';

/* A confirm window, only for actions that are destructive, costly or affect other people
   (003 §6). The question is the title; the body says who is told and what changes. */
export function Confirm({
  open,
  title,
  children,
  label,
  busy,
  onYes,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  label: string;
  busy?: boolean;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <p className="m-0 text-t4 leading-[1.5] text-body">{children}</p>
      <Buttons className="mt-[18px]">
        <Button disabled={busy} onClick={onYes}>
          {label}
        </Button>
        <Button kind="quiet" onClick={onClose}>
          Cancel
        </Button>
      </Buttons>
    </Sheet>
  );
}
