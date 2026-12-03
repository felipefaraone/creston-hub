import { AuthGate } from './auth/AuthGate.tsx';

// Everything starts at sign in. The tokens reference page was removed when Today arrived (M2).
export default function App() {
  return <AuthGate />;
}
