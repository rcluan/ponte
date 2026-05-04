import React from 'react';
import LoginScreen from './LoginScreen.js';

export default function App(): React.ReactElement {
  // Future: route between LoginScreen and an authenticated view if needed.
  // For now the main process drives navigation (hiding/showing this window),
  // so the renderer always shows the login form.
  return <LoginScreen />;
}
