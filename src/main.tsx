import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './ui/app/App';
import { AudioProvider } from './ui/app/providers/AudioProvider';
import { CalibrationProvider } from './ui/app/providers/CalibrationProvider';
import { CalibrationAudioSync } from './ui/app/providers/CalibrationAudioSync';
import { UserProvider } from './ui/app/providers/UserProvider';
import { ErrorBoundary } from './ui/components/common/ErrorBoundary';
import './ui/styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ErrorBoundary>
        <AudioProvider autoInitialize={false}>
          <CalibrationProvider>
            <CalibrationAudioSync />
            <UserProvider>
              <App />
            </UserProvider>
          </CalibrationProvider>
        </AudioProvider>
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>
);
