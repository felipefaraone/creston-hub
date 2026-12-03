import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App.tsx';
import { listenForInstallPrompt } from './pwa/installPrompt.ts';
import { registerServiceWorker } from './pwa/register.ts';

// Before React draws anything: Android may offer the install prompt straight away.
listenForInstallPrompt();
registerServiceWorker();

const root = document.getElementById('root');
if (!root) throw new Error('Root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
