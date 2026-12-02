import { AuthGate } from './auth/AuthGate.tsx';
import TokensPage from './dev/TokensPage.tsx';

// The disposable tokens reference page lives at /dev/tokens until the first real screen (M2).
// Everything else starts at sign in.
export default function App() {
  if (window.location.pathname.startsWith('/dev/tokens')) return <TokensPage />;
  return <AuthGate />;
}
