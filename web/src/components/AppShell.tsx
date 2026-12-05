import { useEffect } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { FluentProvider, makeStyles, tokens } from '@fluentui/react-components';
import { brandCssVars, darkTheme, lightTheme } from '../theme/theme';
import { useThemeMode } from '../theme/ThemeModeContext';
import { PageTransition } from './PageTransition';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';

const useStyles = makeStyles({
  provider: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground2,
    color: tokens.colorNeutralForeground1,
  },
  main: {
    flex: 1,
    width: '100%',
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '24px',
    '@media (max-width: 640px)': { padding: '16px 12px' },
  },
});

export function AppShell() {
  const s = useStyles();
  const { mode } = useThemeMode();
  const location = useLocation();
  // Slug canonicalization on /building/:bin/:slug must not replay the page transition.
  const routeKey = location.pathname.replace(/^(\/building\/[^/]+)\/.*$/, '$1');

  useEffect(() => {
    document.body.style.backgroundColor = mode === 'dark' ? '#0F1824' : '#F5F6F8';
  }, [mode]);

  return (
    <FluentProvider theme={mode === 'dark' ? darkTheme : lightTheme} className={s.provider} style={brandCssVars(mode)}>
      <SiteHeader />
      <main className={s.main} id="main">
        <PageTransition routeKey={routeKey}>
          <Outlet />
        </PageTransition>
      </main>
      <SiteFooter />
      <ScrollRestoration />
    </FluentProvider>
  );
}
