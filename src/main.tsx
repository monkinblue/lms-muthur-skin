import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/share-tech-mono';
import '@fontsource/jetbrains-mono';
import '@/styles/muthur.css';
import { LmsProvider } from '@/state';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LmsProvider>
      <App />
    </LmsProvider>
  </StrictMode>,
);
