import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css'; // Aquí se inyecta Tailwind v4
import App from './App.jsx'; // Tu enrutador maestro

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);