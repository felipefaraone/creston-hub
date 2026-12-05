import { useState } from 'react';
import { initials } from '../auth/me.ts';
import { useFace } from '../lib/faces.ts';

/* A person's face: her approved photo, else her initials on a colour (the prototype's avatar). */
export function Face({
  name,
  path,
  colour = 'var(--color-ink)',
  size = 32,
  label,
}: {
  name: string;
  path?: string | null;
  colour?: string;
  size?: number;
  /** Text for her initials when they stand for someone else, such as the committee login. */
  label?: string;
}) {
  const url = useFace(path);
  const [broken, setBroken] = useState(false);
  const box = { width: size, height: size };
  if (url && !broken) {
    return (
      <img
        src={url}
        alt=""
        aria-hidden
        className="block flex-none rounded-full bg-line object-cover"
        style={box}
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="grid flex-none place-items-center rounded-full font-mono text-t5 font-semibold text-on-ink"
      style={{ ...box, background: colour, fontSize: size >= 72 ? 24 : size >= 56 ? 18 : undefined }}
    >
      {label ?? initials(name)}
    </span>
  );
}
