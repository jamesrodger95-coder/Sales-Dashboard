'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import TopNav from './TopNav';
import ChatAssistant from './ChatAssistant';
import JarvisMode from './JarvisMode';
import QuickLog from './QuickLog';
import SplashScreen from './SplashScreen';

// Renders the sales-dashboard chrome (top nav, Jarvis, chat, quick-log, splash)
// on every route EXCEPT /ops and /team. Those sections mount their own nav and
// shouldn't show any sales-side assistants — the team doesn't need Jarvis or
// the closing board prompts.
export default function SalesChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const ownChrome = pathname?.startsWith('/ops') || pathname?.startsWith('/team');

  useEffect(() => {
    try { localStorage.removeItem('bd-board-cards'); } catch { /* storage disabled */ }
    const reload = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', reload);
    return () => window.removeEventListener('pageshow', reload);
  }, []);

  if (pathname === '/sign-in') return <>{children}</>;
  if (ownChrome) {
    // Ops and team routes provide their own layout — render children without sales chrome
    // and without the pt-14 spacer that offsets the sales top nav.
    return <>{children}</>;
  }

  return (
    <>
      <SplashScreen />
      <TopNav />
      <main className="pt-14 min-h-screen">{children}</main>
      <ChatAssistant />
      <JarvisMode />
      <QuickLog />
    </>
  );
}
