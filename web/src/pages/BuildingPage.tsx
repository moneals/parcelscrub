import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Badge,
  Button,
  Caption1,
  makeStyles,
  Tab,
  TabList,
  Title2,
  tokens,
} from '@fluentui/react-components';
import {
  BuildingRegular,
  CertificateRegular,
  ChatWarningRegular,
  ClipboardTaskListLtrRegular,
  DocumentBulletListRegular,
  DocumentPdfRegular,
  GavelRegular,
  HistoryRegular,
  SearchRegular,
} from '@fluentui/react-icons';
import type { BuildingResponse } from '@shared/types/api.js';
import { api } from '../api';
import { useRouterLink } from '../components/AppLink';
import { BuildingPhoto } from '../components/BuildingPhoto';
import { DossierCta } from '../components/DossierCta';
import { LocalLawBadges } from '../components/LocalLawBadges';
import { MonitorCapture } from '../components/MonitorCapture';
import { Scorecard } from '../components/Scorecard';
import { SectionTitle } from '../components/SectionTitle';
import { EmptyState, ErrorState, PageSkeleton } from '../components/StateViews';
import { StatusBadge } from '../components/StatusBadge';
import { StreetViewButton } from '../components/StreetViewButton';
import { SwoBanner } from '../components/SwoBanner';
import { TeaserLog } from '../components/TeaserLog';
import { TitleAlert } from '../components/TitleAlert';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useInitialData } from '../hooks/useInitialData';
import { AERIAL_CREDIT } from '../lib/buildingPhoto';
import { formatAsOf } from '../lib/format';

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '20px' },
  profile: {
    display: 'grid',
    gridTemplateColumns: 'minmax(240px, 1fr) 2fr',
    gap: '20px',
    alignItems: 'center',
    '@media (max-width: 760px)': { gridTemplateColumns: '1fr' },
  },
  photo: { boxShadow: 'var(--ps-elev-2)' },
  identity: { display: 'flex', flexDirection: 'column', gap: '10px' },
  h1: { margin: 0, letterSpacing: '-0.015em', lineHeight: 1.15 },
  muted: { color: tokens.colorNeutralForeground3 },
  facts: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  split: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 2fr) minmax(280px, 1fr)',
    gap: '20px',
    alignItems: 'start',
    '@media (max-width: 960px)': { gridTemplateColumns: '1fr' },
  },
  col: { display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 },
  aside: { display: 'flex', flexDirection: 'column', gap: '12px', position: 'sticky', top: '120px', '@media (max-width: 960px)': { position: 'static' } },
  tabs: { borderBottom: `1px solid ${tokens.colorNeutralStroke1}` },
});

type TabKey = 'violations' | 'permits' | 'complaints' | 'co';
type ListTab = Exclude<TabKey, 'co'>;

const OPEN_NOUN: Record<ListTab, string> = {
  violations: 'open violations',
  permits: 'open permits and jobs',
  complaints: 'DOB complaints from the last 90 days',
};

// Responses cached before open lists existed (max-age 1h) lack `open`.
const NO_OPEN: BuildingResponse['open'] = {
  violations: { items: [], total: 0 },
  permits: { items: [], total: 0 },
  complaints: { items: [], total: 0 },
};

function BuildingView({ data }: { data: BuildingResponse }) {
  const s = useStyles();
  const { building: b, summary, teaser } = data;
  const open = data.open ?? NO_OPEN;
  const [tab, setTab] = useState<TabKey>('co');
  const dossierRef = useRef<HTMLDivElement>(null);
  const sc = summary.scorecard;

  const facts = [
    `BIN ${b.bin}`,
    `BBL ${b.bblDisplay}`,
    `Block ${b.block} / Lot ${b.lot}`,
    b.yearBuilt ? `Built ${b.yearBuilt}` : null,
    b.floors ? `${b.floors} floors` : null,
    b.unitsRes ? `${b.unitsRes} units` : null,
    b.bldgClass ? `${b.bldgClass} ${b.bldgClassLabel ?? ''}`.trim() : null,
    b.historicDistrict ?? null,
    b.individualLandmark ? 'Individual landmark' : null,
  ].filter((f): f is string => f !== null);

  const scrollToDossier = () => dossierRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const tabCounts: Record<TabKey, number | null> = {
    violations: open.violations.total,
    permits: open.permits.total,
    complaints: open.complaints.total,
    co: null,
  };
  const tabLabels: Record<TabKey, string> = {
    violations: 'Violations',
    permits: 'Permits',
    complaints: 'Complaints',
    co: 'Certificates of Occupancy',
  };
  const tabIcons: Record<TabKey, JSX.Element> = {
    violations: <GavelRegular />,
    permits: <DocumentBulletListRegular />,
    complaints: <ChatWarningRegular />,
    co: <CertificateRegular />,
  };

  return (
    <div className={s.page}>
      <SwoBanner swo={summary.swo} vacate={summary.vacate} />

      <section className={s.profile} aria-label="Building profile">
        <BuildingPhoto
          bin={b.bin}
          alt={`Aerial view of ${b.addressLine}, ${b.cityLine} with the building outlined`}
          caption={AERIAL_CREDIT}
          className={s.photo}
          action={data.streetView && <StreetViewButton streetView={data.streetView} address={`${b.addressLine}, ${b.cityLine}`} />}
        />
        <div className={s.identity}>
          <Title2 as="h1" className={s.h1}>
            {b.addressLine}, {b.cityLine}
          </Title2>
          <Caption1 className={s.muted}>
            {b.akas.length > 0 && <>AKA {b.akas.join(', ')} · </>}Data as of {formatAsOf(summary.asOf)}
          </Caption1>
          <div className={s.facts}>
            {facts.map((f) => (
              <Badge key={f} appearance="outline" color="informative" shape="rounded" size="large">
                {f}
              </Badge>
            ))}
            <StatusBadge tone={b.co.exists ? 'success' : 'warning'} size="large">
              {b.co.exists ? `CO on file (${b.co.issued ?? 'date unknown'})` : 'No CO on file'}
            </StatusBadge>
          </div>
        </div>
      </section>

      <Scorecard scorecard={sc} />

      <SectionTitle icon={<ClipboardTaskListLtrRegular />} title="Local Law compliance" hint={`${summary.localLaws.length} programs checked`} />
      <LocalLawBadges laws={summary.localLaws} />

      <div className={s.split}>
        <div className={s.col}>
          <SectionTitle icon={<HistoryRegular />} title="Recent records (preview)" hint={`${teaser.length} most recent · masked`} />
          {teaser.length > 0 ? (
            <TeaserLog events={teaser} showDossierNote />
          ) : (
            <EmptyState icon={<HistoryRegular />} title="No public records in the last 5 years" body="Older records are included in the full dossier." />
          )}
        </div>
        <aside className={s.aside} ref={dossierRef} aria-label="Actions">
          <TitleAlert alert={summary.titleAlert} />
          <DossierCta bin={b.bin} />
          <MonitorCapture bin={b.bin} address={b.addressLine} />
        </aside>
      </div>

      <TabList className={s.tabs} selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as TabKey)}>
        {(Object.keys(tabLabels) as TabKey[]).map((k) => (
          <Tab key={k} value={k} icon={tabIcons[k]}>
            {tabLabels[k]}
            {tabCounts[k] !== null ? ` (${tabCounts[k]})` : ''}
          </Tab>
        ))}
      </TabList>

      {tab === 'co' ? (
        <EmptyState
          icon={<CertificateRegular />}
          title={b.co.exists ? `No Certificates of Occupancy after ${b.co.issued} on file` : 'No Certificate of Occupancy on file'}
          body={
            b.co.exists
              ? `The ${b.co.issued} CO is the latest on record. Amendments or TCOs filed after alterations may exist in DOB archives.`
              : 'Pre-1938 buildings often have no CO. The dossier checks BIS and DOB NOW for letters of no objection and TCOs.'
          }
          action={
            <Button appearance="primary" icon={<DocumentPdfRegular />} onClick={scrollToDossier}>
              Check amended CO status in dossier
            </Button>
          }
        />
      ) : open[tab].items.length > 0 ? (
        <TeaserLog
          events={open[tab].items}
          hideAmounts
          label={`${tabLabels[tab]}: ${OPEN_NOUN[tab]}`}
          footer={
            open[tab].total > open[tab].items.length
              ? `Showing the newest ${open[tab].items.length} of ${open[tab].total} ${OPEN_NOUN[tab]} · full list, penalties and cure details in the dossier`
              : `All ${open[tab].total} ${OPEN_NOUN[tab]} · penalties, hearing and cure details and unmasked record numbers in the dossier`
          }
        />
      ) : (
        <EmptyState
          icon={tabIcons[tab]}
          title={`No ${OPEN_NOUN[tab]}`}
          body={`The dossier includes the building's full ${tabLabels[tab].toLowerCase()} history, including resolved records.`}
          action={
            <Button appearance="primary" icon={<DocumentPdfRegular />} onClick={scrollToDossier}>
              See full history in the dossier
            </Button>
          }
        />
      )}
    </div>
  );
}

export function BuildingPage() {
  const { bin = '', slug } = useParams();
  const navigate = useNavigate();
  const searchLink = useRouterLink('/');
  const { state, retry } = useInitialData(
    'building',
    // Pages cached before open lists existed embed data without `open`; refetch instead of showing empty tabs.
    (d) => d.building.bin === bin && Boolean(d.open),
    () => api.getBuilding(bin),
    bin,
  );

  const data = state.status === 'data' ? state.data : null;
  useDocumentTitle(data ? `${data.building.addressLine}, ${data.building.cityLine} (BIN ${data.building.bin})` : `BIN ${bin}`);

  useEffect(() => {
    if (data && slug !== data.building.slug) navigate(data.building.canonicalPath, { replace: true });
  }, [data, slug, navigate]);

  if (state.status === 'loading') return <PageSkeleton label={`Loading BIN ${bin}`} />;
  if (state.status === 'error') {
    if (state.error.status === 404) {
      return (
        <EmptyState
          icon={<BuildingRegular />}
          title={`No building found for BIN ${bin}`}
          body="BINs are 7 digits and start with the borough code (1 Manhattan · 2 Bronx · 3 Brooklyn · 4 Queens · 5 Staten Island). Try searching by address instead."
          action={
            <Button appearance="primary" icon={<SearchRegular />} as="a" {...searchLink}>
              Search by address
            </Button>
          }
        />
      );
    }
    return <ErrorState error={state.error} onRetry={retry} title={`Couldn't load BIN ${bin}`} />;
  }
  return <BuildingView data={state.data} />;
}
