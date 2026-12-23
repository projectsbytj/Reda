/**
 * Starting point of the interface: puts the React app into the page.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
// The font of the interface and the code. It is part of the app, so it works offline.
import '@fontsource-variable/jetbrains-mono/wght.css';
import '@fontsource-variable/jetbrains-mono/wght-italic.css';
import './styles.css';

const root = document.getElementById('root');
if (!root) {
  // Only possible if index.html is broken; a clear message beats a blank window.
  throw new Error('index.html has no element with id "root"');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
