import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAudioContext } from './providers/AudioProvider';
import { useUser } from './providers/UserProvider';
import { useCalibration } from './providers/CalibrationProvider';
import { Layout } from '../components/layout/Layout';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { RouteAnnouncer } from '../components/common/RouteAnnouncer';
import { NetworkStatus } from '../components/common/NetworkStatus';
import { InstallPrompt } from '../components/common/InstallPrompt';
import { StartupError } from '../components/common/StartupError';
import { isOnboardingInProgress } from '@/calibration/onboarding-flow';

const Landing = lazy(() =>
  import('../pages/Landing').then((module) => ({ default: module.Landing }))
);
const Onboarding = lazy(() =>
  import('../pages/Onboarding').then((module) => ({ default: module.Onboarding }))
);
const Diagnostic = lazy(() =>
  import('../pages/Diagnostic').then((module) => ({ default: module.Diagnostic }))
);
const Dashboard = lazy(() =>
  import('../pages/Dashboard').then((module) => ({ default: module.Dashboard }))
);
const ModuleTraining = lazy(() =>
  import('../pages/ModuleTraining').then((module) => ({ default: module.ModuleTraining }))
);
const Settings = lazy(() =>
  import('../pages/Settings').then((module) => ({ default: module.Settings }))
);
const Offline = lazy(() =>
  import('../pages/Offline').then((module) => ({ default: module.Offline }))
);

function AppContent() {
  const {
    audioContext,
    error: audioError,
    initialize,
    isInitializing,
    isReady,
  } = useAudioContext();
  const {
    user,
    initializeUser,
    initializationError: userError,
    isLoading: userLoading,
  } = useUser();
  const { activeProfile, calibrationStep, isLoadingProfiles } = useCalibration();
  const { pathname } = useLocation();
  const audioRequired = pathname !== '/offline' && (pathname !== '/' || Boolean(activeProfile));

  React.useEffect(() => {
    initializeUser().catch(console.error);
  }, [initializeUser]);

  React.useEffect(() => {
    if (audioRequired && !isReady && !isInitializing && !audioError) {
      initialize().catch(console.error);
    }
  }, [audioRequired, audioError, initialize, isInitializing, isReady]);

  if (userLoading || isLoadingProfiles || (audioRequired && !isReady && !audioError)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <LoadingSpinner size="lg" text="Initializing audio engine..." />
      </div>
    );
  }

  if (userError) {
    return (
      <StartupError
        title="Local data could not load"
        description="Check that this browser allows local storage and IndexedDB, then try again. No data has been deleted."
        error={userError}
        retryLabel="Retry local data loading"
        isRetrying={userLoading}
        onRetry={() => {
          void initializeUser().catch(console.error);
        }}
      />
    );
  }

  if (audioError && !audioContext) {
    return (
      <StartupError
        title="Audio could not start"
        description="Check your output device and browser audio permissions, then try again. Your saved training data is still on this device."
        error={audioError}
        retryLabel="Retry audio initialization"
        isRetrying={isInitializing}
        onRetry={() => {
          void initialize().catch(console.error);
        }}
      />
    );
  }

  const onboardingInProgress = isOnboardingInProgress(calibrationStep);
  const needsDiagnostic = !user?.diagnosticResult;
  const diagnosticElement =
    !activeProfile || onboardingInProgress ? <Navigate to="/onboarding" replace /> : <Diagnostic />;

  const homeTitle = !activeProfile
    ? 'Welcome'
    : onboardingInProgress
      ? 'Onboarding'
      : needsDiagnostic
        ? 'Diagnostic Assessment'
        : 'Dashboard';

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <RouteAnnouncer homeTitle={homeTitle} />
      <div id="main-content" tabIndex={-1}>
        <Routes>
          <Route path="/offline" element={<Offline />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/diagnostic" element={diagnosticElement} />
          <Route
            path="/"
            element={
              !activeProfile ? (
                <Landing />
              ) : onboardingInProgress ? (
                <Navigate to="/onboarding" replace />
              ) : needsDiagnostic ? (
                <Navigate to="/diagnostic" replace />
              ) : (
                <Layout>
                  <Dashboard />
                </Layout>
              )
            }
          />
          <Route element={<Layout />}>
            <Route
              path="/module/:moduleId"
              element={
                activeProfile && !needsDiagnostic && !onboardingInProgress ? (
                  <ModuleTraining />
                ) : (
                  <Navigate
                    to={!activeProfile || onboardingInProgress ? '/onboarding' : '/diagnostic'}
                    replace
                  />
                )
              }
            />
            <Route
              path="/settings"
              element={
                activeProfile && !onboardingInProgress ? (
                  <Settings />
                ) : (
                  <Navigate to="/onboarding" replace />
                )
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <NetworkStatus />
      <InstallPrompt />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<LoadingSpinner text="Loading..." />}>
        <AppContent />
      </Suspense>
    </ErrorBoundary>
  );
}
