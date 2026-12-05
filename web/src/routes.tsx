import { createBrowserRouter } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { BuildingPage } from './pages/BuildingPage';
import { CheckoutSuccessPage } from './pages/CheckoutSuccessPage';
import { CodePage } from './pages/CodePage';
import { DevelopersPage } from './pages/DevelopersPage';
import { LegalPage } from './pages/LegalPage';
import { LocalLawGuidePage } from './pages/LocalLawGuidePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SearchPage } from './pages/SearchPage';
import { ViolationPage } from './pages/ViolationPage';
import { WatchdogPage } from './pages/WatchdogPage';

// React Router v6 ranks static segments above dynamic ones, so /issue/code/* and
// /issue/local-law/* always win over /issue/:violationId regardless of order.
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <SearchPage /> },
      { path: '/building/:bin/:slug?', element: <BuildingPage /> },
      { path: '/issue/code/:code', element: <CodePage /> },
      { path: '/issue/local-law/:law', element: <LocalLawGuidePage /> },
      { path: '/issue/:violationId', element: <ViolationPage /> },
      { path: '/watchdog', element: <WatchdogPage /> },
      { path: '/checkout/success', element: <CheckoutSuccessPage /> },
      { path: '/developers', element: <DevelopersPage /> },
      { path: '/legal', element: <LegalPage /> },
      { path: '/legal/:doc', element: <LegalPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
