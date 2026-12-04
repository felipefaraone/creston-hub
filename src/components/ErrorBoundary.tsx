import { Component, type ReactNode } from 'react';

/* If a screen fails while drawing, she sees a plain message and a way back, never a blank app.
   Nothing about the error is shown or sent anywhere (no analytics, doc 05). */
export class ErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { failed: boolean; key: string }
> {
  state = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { failed: boolean; key: string }) {
    // Moving to another screen tries again.
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert">
        <h1 className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em]">
          Something went wrong.
        </h1>
        <p className="m-0 text-t4 text-body">This screen could not be shown. Nothing you saved is lost.</p>
        <button
          type="button"
          className="mt-5 inline-flex min-h-tap-sm items-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-body"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}
