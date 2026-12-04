import { Button, Buttons, Title } from './Controls.tsx';

/* While a screen reads its data: "One moment"; if the read fails, "Cannot connect" with Try
   again, never a blank screen or an empty list that looks true (review, 5 Dec). */
export function Loading({
  eyebrow,
  title = 'One moment',
  failed,
  reload,
}: {
  eyebrow: string;
  title?: string;
  failed: boolean;
  reload: () => unknown;
}) {
  return (
    <>
      <Title eyebrow={eyebrow} title={failed ? 'Cannot connect' : title} />
      {failed && (
        <Buttons className="mt-5">
          <Button kind="quiet" tiny onClick={() => void reload()}>
            Try again
          </Button>
        </Buttons>
      )}
    </>
  );
}

/** The same, inside a screen that already has its title. */
export function LoadFailed({ reload }: { reload: () => unknown }) {
  return (
    <div className="mt-gin flex items-center gap-3 text-t4 text-mute">
      Cannot connect.
      <Button kind="quiet" tiny onClick={() => void reload()}>
        Try again
      </Button>
    </div>
  );
}
