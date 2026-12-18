import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

import { lazy, Suspense } from 'react';

// Testbereich für Figuren (nur im Entwicklungsmodus: npm run dev, dann /?testbereich)
const TestBench = import.meta.env.DEV ? lazy(() => import('./TestBench.jsx')) : null;
const testing = TestBench && new URLSearchParams(location.search).has('testbereich');
createRoot(document.getElementById('root')).render(
  testing ? (
    <Suspense fallback={null}>
      <TestBench />
    </Suspense>
  ) : (
    <App />
  ),
);
