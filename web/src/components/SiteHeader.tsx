import { useLocation, useNavigate } from 'react-router-dom';
import {
  Button,
  makeStyles,
  Tab,
  TabList,
  Tooltip,
  tokens,
  type SelectTabData,
} from '@fluentui/react-components';
import {
  AlertRegular,
  BookRegular,
  BuildingRegular,
  CodeRegular,
  DarkThemeRegular,
  SearchRegular,
  WeatherSunnyRegular,
} from '@fluentui/react-icons';
import { useThemeMode } from '../theme/ThemeModeContext';

const useStyles = makeStyles({
  header: {
    position: 'sticky',
    top: 0,
    zIndex: 10,
    backgroundColor: 'var(--ps-chrome)',
    color: 'var(--ps-chrome-ink)',
    boxShadow: 'var(--ps-elev-2)',
  },
  bar: {
    maxWidth: '1200px',
    margin: '0 auto',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    padding: '10px 24px',
  },
  brand: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '10px',
    color: 'inherit',
    textDecoration: 'none',
    fontWeight: 700,
    fontSize: '16px',
    letterSpacing: '-0.01em',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
    fontFamily: 'inherit',
  },
  logo: {
    width: '30px',
    height: '30px',
    borderRadius: tokens.borderRadiusMedium,
    display: 'grid',
    placeItems: 'center',
    backgroundColor: '#FFFFFF',
    color: '#1B365D',
    fontSize: '12px',
    fontWeight: 800,
    position: 'relative',
    '::after': {
      content: '""',
      position: 'absolute',
      left: '6px',
      right: '6px',
      bottom: '4px',
      height: '2px',
      borderRadius: '1px',
      backgroundColor: 'var(--ps-accent)',
    },
  },
  tagline: {
    fontWeight: 400,
    fontSize: '12px',
    color: 'var(--ps-chrome-muted)',
    '@media (max-width: 720px)': { display: 'none' },
  },
  actions: { display: 'flex', alignItems: 'center', gap: '4px' },
  iconBtn: {
    color: 'var(--ps-chrome-ink)',
    ':hover': { color: 'var(--ps-chrome-ink)', backgroundColor: 'rgba(255,255,255,0.12)' },
    ':hover:active': { color: 'var(--ps-chrome-ink)', backgroundColor: 'rgba(255,255,255,0.18)' },
  },
  navWrap: {
    backgroundColor: tokens.colorNeutralBackground1,
    borderBottom: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  nav: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '0 16px',
    overflowX: 'auto',
  },
});

const NAV = [
  { value: '/', label: 'Search', icon: <SearchRegular /> },
  { value: '/watchdog', label: 'Watchdog', icon: <AlertRegular /> },
  { value: '/issue/local-law/ll11', label: 'Local Law Guide', icon: <BookRegular /> },
  { value: '/developers', label: 'Developers', icon: <CodeRegular /> },
] as const;

function selectedFor(pathname: string): string {
  if (pathname.startsWith('/watchdog')) return '/watchdog';
  if (pathname.startsWith('/issue/local-law')) return '/issue/local-law/ll11';
  if (pathname.startsWith('/developers')) return '/developers';
  if (pathname.startsWith('/building')) return '/building';
  if (pathname === '/') return '/';
  return '';
}

export function SiteHeader() {
  const s = useStyles();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { mode, toggle } = useThemeMode();
  const selected = selectedFor(pathname);
  const onBuilding = selected === '/building';

  const onTabSelect = (_: unknown, data: SelectTabData) => {
    const value = String(data.value);
    if (value !== '/building') navigate(value);
  };

  return (
    <>
      <header className={s.header}>
        <div className={s.bar}>
          <button type="button" className={s.brand} onClick={() => navigate('/')} aria-label="parcelscrub home">
            <span className={s.logo} aria-hidden="true">
              PS
            </span>
            parcelscrub
            <span className={s.tagline}>NYC building due diligence</span>
          </button>
          <div className={s.actions}>
            <Tooltip content="Search records" relationship="label">
              <Button appearance="transparent" className={s.iconBtn} icon={<SearchRegular />} onClick={() => navigate('/')} />
            </Tooltip>
            <Tooltip content="Watchdog alerts" relationship="label">
              <Button appearance="transparent" className={s.iconBtn} icon={<AlertRegular />} onClick={() => navigate('/watchdog')} />
            </Tooltip>
            <Tooltip content={mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} relationship="label">
              <Button
                appearance="transparent"
                className={s.iconBtn}
                icon={mode === 'dark' ? <WeatherSunnyRegular /> : <DarkThemeRegular />}
                onClick={toggle}
              />
            </Tooltip>
          </div>
        </div>
      </header>
      <nav className={s.navWrap} aria-label="Primary">
        <div className={s.nav}>
          <TabList size="small" selectedValue={selected} onTabSelect={onTabSelect}>
            <Tab value={NAV[0].value} icon={NAV[0].icon}>
              {NAV[0].label}
            </Tab>
            {onBuilding && (
              <Tab value="/building" icon={<BuildingRegular />}>
                Building
              </Tab>
            )}
            {NAV.slice(1).map((n) => (
              <Tab key={n.value} value={n.value} icon={n.icon}>
                {n.label}
              </Tab>
            ))}
          </TabList>
        </div>
      </nav>
    </>
  );
}
