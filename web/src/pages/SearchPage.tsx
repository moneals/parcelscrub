import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Body1,
  Button,
  Caption1,
  Card,
  CardFooter,
  CardHeader,
  CardPreview,
  makeStyles,
  mergeClasses,
  Subtitle2,
  tokens,
} from '@fluentui/react-components';
import {
  AlertRegular,
  ArrowRightRegular,
  BookRegular,
  BuildingRegular,
  DocumentSearchRegular,
  GavelRegular,
  SearchRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import type { HighRiskBuilding, SearchResult } from '@shared/types/api.js';
import { api } from '../api';
import { AppLink, useRouterLink } from '../components/AppLink';
import { BuildingPhoto } from '../components/BuildingPhoto';
import { useHeroButtonStyles, useLiftStyles } from '../components/buttonStyles';
import { Hero } from '../components/Hero';
import { SearchBox } from '../components/SearchBox';
import { SectionTitle } from '../components/SectionTitle';
import { CardGridSkeleton, EmptyState, ErrorState } from '../components/StateViews';
import { StatusBadge, toneForLevel } from '../components/StatusBadge';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useApiQuery, useInitialData } from '../hooks/useInitialData';
import { AERIAL_CREDIT, HERO_SKYLINE_URL } from '../lib/buildingPhoto';

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '20px' },
  stat: { margin: 0, fontSize: '13px', opacity: 0.85 },
  grid: { display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' },
  card: { padding: 0, overflow: 'hidden' },
  preview: { position: 'relative' },
  previewBadge: { position: 'absolute', top: '10px', right: '10px' },
  // One line with an ellipsis: the full signal is repeated under the photo (and in the tooltip).
  photoBadge: { maxWidth: '100%', minWidth: 0 },
  photoBadgeText: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
  cardBody: { padding: '0 14px', display: 'flex', flexDirection: 'column', gap: '6px' },
  signal: { color: tokens.colorNeutralForeground1, fontWeight: 600 },
  meta: { color: tokens.colorNeutralForeground3 },
  footer: { padding: '0 14px 14px', justifyContent: 'space-between', alignItems: 'center' },
  results: { display: 'flex', flexDirection: 'column', gap: '8px' },
  resultCard: { padding: '12px 14px', cursor: 'pointer' },
  resultIcon: {
    width: '36px',
    height: '36px',
    borderRadius: tokens.borderRadiusMedium,
    display: 'grid',
    placeItems: 'center',
    backgroundColor: tokens.colorBrandBackground2,
    color: 'var(--ps-primary)',
    fontSize: '20px',
  },
});

function HighRiskCard({ b }: { b: HighRiskBuilding }) {
  const s = useStyles();
  const lift = useLiftStyles();
  const link = useRouterLink(b.path);
  const [headline] = b.signal.split(' · ');
  return (
    <Card className={mergeClasses(s.card, lift.lift)} appearance="outline">
      <CardPreview>
        <BuildingPhoto
          bin={b.bin}
          alt={`Aerial view of ${b.address} with the building outlined`}
          caption={AERIAL_CREDIT}
          overlay={
            <StatusBadge tone={toneForLevel(b.level)} className={s.photoBadge} title={headline}>
              <span className={s.photoBadgeText}>{headline}</span>
            </StatusBadge>
          }
        />
      </CardPreview>
      <CardHeader
        className={s.cardBody}
        header={
          <Subtitle2 as="h3">
            <AppLink to={b.path}>{b.address}</AppLink>
          </Subtitle2>
        }
        description={<Body1 className={s.signal}>{b.signal}</Body1>}
      />
      <CardFooter className={s.footer}>
        <Caption1 className={s.meta}>
          BIN {b.bin} · {b.borough}
        </Caption1>
        <Button as="a" appearance="subtle" size="small" icon={<ArrowRightRegular />} iconPosition="after" {...link}>
          View scorecard
        </Button>
      </CardFooter>
    </Card>
  );
}

const RESULT_ICON: Record<SearchResult['type'], JSX.Element> = {
  building: <BuildingRegular />,
  violation: <GavelRegular />,
  code: <BookRegular />,
};

function ResultRow({ r }: { r: SearchResult }) {
  const s = useStyles();
  const lift = useLiftStyles();
  const navigate = useNavigate();
  return (
    <Card
      className={mergeClasses(s.resultCard, lift.lift)}
      appearance="outline"
      onClick={() => navigate(r.path)}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') navigate(r.path);
      }}
    >
      <CardHeader
        image={<span className={s.resultIcon}>{RESULT_ICON[r.type]}</span>}
        header={<Subtitle2>{r.label}</Subtitle2>}
        description={<Caption1 className={s.meta}>{r.sublabel}</Caption1>}
        action={r.signal ? <StatusBadge tone="warning">{r.signal.split(' · ')[0]}</StatusBadge> : undefined}
      />
    </Card>
  );
}

function SearchResults({ q }: { q: string }) {
  const s = useStyles();
  const { state, retry } = useApiQuery(() => api.search(q), q);
  const guideLink = useRouterLink('/issue/local-law/ll11');
  return (
    <section aria-label="Search results" className={s.page}>
      <SectionTitle
        icon={<DocumentSearchRegular />}
        title={`Results for “${q}”`}
        hint={state.status === 'data' ? `${state.data.results.length} match${state.data.results.length === 1 ? '' : 'es'}` : undefined}
      />
      {state.status === 'loading' && <CardGridSkeleton count={2} label="Searching records" />}
      {state.status === 'error' && <ErrorState error={state.error} onRetry={retry} title="Search is unavailable" />}
      {state.status === 'data' && state.data.results.length === 0 && (
        <EmptyState
          icon={<SearchRegular />}
          title="No matching buildings or violations"
          body="Try the house number and street (1418 Bedford Ave), a 7-digit BIN (3031427), or an ECB/DOB violation number (35912345X)."
          action={
            <Button appearance="primary" icon={<BookRegular />} as="a" {...guideLink}>
              Browse Local Law guides
            </Button>
          }
        />
      )}
      {state.status === 'data' && state.data.results.length > 0 && (
        <div className={s.results}>
          {state.data.results.map((r) => (
            <ResultRow key={r.path} r={r} />
          ))}
        </div>
      )}
    </section>
  );
}

export function SearchPage() {
  const s = useStyles();
  const heroBtn = useHeroButtonStyles();
  const [params, setParams] = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  const watchdogLink = useRouterLink('/watchdog');
  const { state, retry } = useInitialData('home', () => true, () => api.getHome());

  useDocumentTitle(q ? `Search “${q}”` : 'parcelscrub — NYC building due diligence');

  return (
    <div className={s.page}>
      <Hero
        eyebrow="NYC building risk & compliance"
        title="Know every violation, fine, and open permit on any NYC building."
        subtitle="Instant risk scorecards for pre-closing due diligence — plus 24/7 Watchdog alerts when new DOB, HPD, or OATH/ECB issues hit."
        imageUrl={HERO_SKYLINE_URL}
        actions={
          <Button as="a" className={heroBtn.ghost} icon={<AlertRegular />} {...watchdogLink}>
            Set up 24/7 Watchdog alerts →
          </Button>
        }
      >
        <SearchBox key={q} initialQuery={q} onDark onSearch={(next) => setParams({ q: next })} />
        <p className={s.stat}>
          {state.status === 'data' && state.data.buildingCount
            ? `${state.data.buildingCount.toLocaleString('en-US')} NYC buildings indexed`
            : 'Every NYC building indexed'}{' '}
          · updated hourly from DOB, HPD & OATH
        </p>
      </Hero>

      {q && <SearchResults q={q} />}

      <SectionTitle
        icon={<WarningRegular />}
        title="Recent high-risk buildings"
        hint={state.status === 'data' ? `${state.data.highRisk.length} buildings · last 24 hours` : undefined}
      />
      {state.status === 'loading' && <CardGridSkeleton count={4} label="Loading high-risk buildings" />}
      {state.status === 'error' && <ErrorState error={state.error} onRetry={retry} title="Couldn't load high-risk buildings" />}
      {state.status === 'data' && state.data.highRisk.length === 0 && (
        <EmptyState
          icon={<BuildingRegular />}
          title="No new high-risk signals in the last 24 hours"
          body="We check DOB, OATH/ECB, HPD and Local Law filings every hour. Search any address to see its full scorecard."
          action={
            <Button appearance="primary" icon={<AlertRegular />} as="a" {...watchdogLink}>
              Get alerted with Watchdog
            </Button>
          }
        />
      )}
      {state.status === 'data' && state.data.highRisk.length > 0 && (
        <div className={s.grid}>
          {state.data.highRisk.map((b) => (
            <HighRiskCard key={b.bin} b={b} />
          ))}
        </div>
      )}
    </div>
  );
}
