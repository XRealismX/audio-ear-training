import React from 'react';
import { useLocation } from 'react-router-dom';

const MODULE_TITLES: Record<string, string> = {
  eq: 'EQ Trainer',
  dynamics: 'Dynamics Trainer',
  spatial: 'Spatial Trainer',
  level: 'Level & Loudness Trainer',
};

function routeTitle(pathname: string, homeTitle: string): string {
  if (pathname === '/') return homeTitle;
  if (pathname === '/onboarding') return 'Onboarding';
  if (pathname === '/diagnostic') return 'Diagnostic Assessment';
  if (pathname === '/settings') return 'Settings';
  if (pathname === '/offline') return 'Offline';
  if (pathname.startsWith('/module/')) {
    return MODULE_TITLES[pathname.split('/')[2]] ?? 'Training Module';
  }
  return 'Audio Ear Training';
}

export function RouteAnnouncer({ homeTitle = 'Dashboard' }: { homeTitle?: string }) {
  const { pathname } = useLocation();
  const [announcement, setAnnouncement] = React.useState('');

  React.useEffect(() => {
    const title = routeTitle(pathname, homeTitle);
    document.title = `${title} · Audio Ear Training`;
    setAnnouncement(`${title} page loaded`);
  }, [pathname, homeTitle]);

  React.useEffect(() => {
    // Move focus only on navigation: re-running this when homeTitle changes
    // (e.g. user data resolving) would steal focus from mid-page interactions.
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('#main-content h1, #main-content h2');
      if (!heading) return;
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {announcement}
    </p>
  );
}
