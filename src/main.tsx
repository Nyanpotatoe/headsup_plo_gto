import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { assert } from '@/lib';
import '@fontsource-variable/inter';
import '@/styles/theme.css';

const container = document.getElementById('root');
assert(container, 'missing #root element');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
