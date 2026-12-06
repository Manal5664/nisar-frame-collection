import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles.css';

let initialData = null;
const bootstrapElement = document.getElementById('nfc-bootstrap-data');
if (bootstrapElement) {
  try {
    initialData = JSON.parse(bootstrapElement.textContent || 'null');
  } catch (error) {
    console.error('The server-rendered storefront data could not be read.', error);
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App initialData={initialData} />
    </BrowserRouter>
  </React.StrictMode>,
);
