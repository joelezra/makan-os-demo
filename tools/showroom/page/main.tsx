import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@makan/command-center/styles.css';
import './showroom.css';
import { App } from './app.tsx';

document.documentElement.lang = 'en';
const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
