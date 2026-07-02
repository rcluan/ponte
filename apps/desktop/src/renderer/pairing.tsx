import React from 'react';
import ReactDOM from 'react-dom/client';
import PairingCodeScreen from './PairingCodeScreen.js';
import './i18n/index.js';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PairingCodeScreen />
  </React.StrictMode>,
);
