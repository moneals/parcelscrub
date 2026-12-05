import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Body1,
  Button,
  Caption1,
  Card,
  CardFooter,
  CardHeader,
  Field,
  Input,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  ProgressBar,
  Spinner,
  Subtitle1,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  CodeRegular,
  DataUsageRegular,
  KeyRegular,
  OpenRegular,
  PlugConnectedRegular,
  RocketRegular,
  ServerRegular,
  TopSpeedRegular,
} from '@fluentui/react-icons';
import type { V1Usage } from '@shared/types/api.js';
import type { DevApiTier } from '@shared/types/entities.js';
import { DEV_API_TIERS } from '@shared/domain/pricing.js';
import { api, ApiError } from '../api';
import { useHeroButtonStyles, useLiftStyles } from '../components/buttonStyles';
import { Hero } from '../components/Hero';
import { SectionTitle } from '../components/SectionTitle';
import { EmptyState } from '../components/StateViews';
import { StatusBadge } from '../components/StatusBadge';
import { DEV_ENDPOINTS } from '../content/static';
import { useCheckout } from '../hooks/useCheckout';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { formatNumber, maskApiKey } from '../lib/format';

const KEY_STORAGE = 'ps-dev-api-key';

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '18px' },
  curl: {
    margin: 0,
    padding: '10px 12px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: 'rgba(8, 16, 28, 0.55)',
    border: '1px solid rgba(255,255,255,0.18)',
    color: '#E6EDF6',
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: '13px',
    overflowX: 'auto',
    whiteSpace: 'nowrap',
    maxWidth: '100%',
  },
  grid: { display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' },
  tier: { padding: '18px', gap: '10px' },
  featured: { border: '2px solid var(--ps-accent)', boxShadow: 'var(--ps-elev-2)' },
  icon: {
    width: '40px',
    height: '40px',
    borderRadius: tokens.borderRadiusMedium,
    display: 'grid',
    placeItems: 'center',
    fontSize: '22px',
    backgroundColor: tokens.colorBrandBackground2,
    color: 'var(--ps-primary)',
  },
  price: { fontSize: '30px', fontWeight: 700, letterSpacing: '-0.02em' },
  per: { fontSize: '14px', fontWeight: 400, color: tokens.colorNeutralForeground3 },
  muted: { color: tokens.colorNeutralForeground3 },
  keyCard: { padding: '18px', gap: '12px' },
  keyForm: { display: 'flex', gap: '10px', alignItems: 'flex-start', flexWrap: 'wrap' },
  keyField: { flex: '1 1 320px' },
  usageRow: { display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
  tableWrap: {
    overflowX: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: 'var(--ps-elev-1)',
  },
  head: { backgroundColor: tokens.colorNeutralBackground2, fontWeight: 600 },
  code: { fontFamily: tokens.fontFamilyMonospace, fontSize: '13px' },
});

const TIER_ICON: Record<DevApiTier, JSX.Element> = {
  starter: <PlugConnectedRegular />,
  growth: <RocketRegular />,
  scale: <ServerRegular />,
};

type KeyState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'data'; usage: V1Usage };

function readStoredKey(): string {
  try {
    return window.localStorage.getItem(KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

function KeyStatus() {
  const s = useStyles();
  const [key, setKey] = useState(readStoredKey);
  const [checkedKey, setCheckedKey] = useState(readStoredKey);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [state, setState] = useState<KeyState>({ status: 'idle' });

  const check = useCallback(async (k: string) => {
    setState({ status: 'loading' });
    try {
      const usage = await api.getDevUsage(k);
      setState({ status: 'data', usage });
    } catch (err) {
      setState({ status: 'error', error: ApiError.from(err) });
    }
  }, []);

  useEffect(() => {
    if (checkedKey) void check(checkedKey);
  }, [checkedKey, check]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = key.trim();
    if (!/^ps_(live|test)_\w{4,}$/.test(trimmed)) {
      setFieldError('Keys start with ps_live_ or ps_test_ — copy it from your welcome email');
      return;
    }
    setFieldError(null);
    try {
      window.localStorage.setItem(KEY_STORAGE, trimmed);
    } catch {
      /* ignore */
    }
    if (trimmed === checkedKey) void check(trimmed);
    else setCheckedKey(trimmed);
  };

  const masked = checkedKey ? maskApiKey(checkedKey) : null;
  const usage = state.status === 'data' ? state.usage : null;
  const pct = usage ? Math.min(1, usage.used / usage.quota) : 0;

  return (
    <Card className={s.keyCard} appearance="outline">
      <form className={s.keyForm} onSubmit={submit} noValidate>
        <Field
          className={s.keyField}
          label="API key"
          validationState={fieldError ? 'warning' : 'none'}
          validationMessage={fieldError ?? undefined}
          hint={fieldError ? undefined : 'Stored only in this browser'}
        >
          <Input
            type="password"
            value={key}
            onChange={(_, d) => setKey(d.value)}
            placeholder="ps_live_…"
            contentBefore={<KeyRegular />}
            autoComplete="off"
          />
        </Field>
        <Button type="submit" appearance="secondary" style={{ marginTop: 26 }} icon={<DataUsageRegular />} disabled={state.status === 'loading'}>
          Check usage
        </Button>
      </form>

      {state.status === 'idle' && (
        <EmptyState
          icon={<KeyRegular />}
          title="Paste a key to see this month's usage"
          body="You'll get a key by email right after choosing a plan below."
        />
      )}
      {state.status === 'loading' && <Spinner size="small" label={`Verifying ${masked ?? 'key'}…`} />}
      {state.status === 'error' && (
        <MessageBar intent="error" layout="multiline" role="alert">
          <MessageBarBody>
            <MessageBarTitle>
              {state.error.status === 401 ? `Key ${masked} was rejected` : `Couldn't verify key ${masked} — ${state.error.message.replace(/\.$/, '').toLowerCase()}.`}
            </MessageBarTitle>
            {state.error.status === 401 ? state.error.message : 'Retry re-checks the key and reloads current-period usage.'}
          </MessageBarBody>
          {state.error.status !== 401 && checkedKey && (
            <MessageBarActions>
              <Button appearance="primary" size="small" icon={<ArrowClockwiseRegular />} onClick={() => void check(checkedKey)}>
                Retry
              </Button>
            </MessageBarActions>
          )}
        </MessageBar>
      )}
      {usage && (
        <>
          <div className={s.usageRow}>
            <Body1>
              <StatusBadge tone="success">Active</StatusBadge> {masked} · {DEV_API_TIERS[usage.tier].name} tier
            </Body1>
            <Caption1 className={s.muted}>Resets {usage.resetsAt.slice(0, 10)}</Caption1>
          </div>
          <Field
            label={`${formatNumber(usage.used)} of ${formatNumber(usage.quota)} requests this month`}
            validationState={pct > 0.9 ? 'warning' : 'none'}
            validationMessage={pct > 0.9 ? 'Over 90% of quota — requests return 429 once exhausted' : undefined}
          >
            <ProgressBar value={pct} thickness="large" color={pct > 0.9 ? 'warning' : 'brand'} />
          </Field>
        </>
      )}
    </Card>
  );
}

export function DevelopersPage() {
  const s = useStyles();
  const lift = useLiftStyles();
  const heroBtn = useHeroButtonStyles();
  const { start, pendingKey, error } = useCheckout();
  useDocumentTitle('parcelscrub API — NYC building records as JSON');

  const choose = (tier: DevApiTier) => void start({ kind: 'devapi', devTier: tier }, tier);

  return (
    <div className={s.page}>
      <Hero
        eyebrow="Developer API · v1"
        title="parcelscrub API — NYC building records as JSON"
        wide
        subtitle="1.08M buildings · DOB, ECB/OATH, HPD, permits, Local Law status · OpenAPI 3.1"
        actions={
          <>
            <Button
              className={heroBtn.accent}
              icon={pendingKey === 'growth' ? <Spinner size="tiny" /> : <KeyRegular />}
              disabled={pendingKey !== null}
              onClick={() => choose('growth')}
            >
              Get an API key
            </Button>
            <Button
              as="a"
              className={heroBtn.ghost}
              icon={<OpenRegular />}
              href="https://rapidapi.com/search/parcelscrub"
              target="_blank"
              rel="noreferrer"
            >
              View on RapidAPI
            </Button>
          </>
        }
      >
        <pre className={s.curl}>
          <code>curl -H "X-API-Key: ps_live_…" https://www.parcelscrub.com/api/v1/buildings/3031427</code>
        </pre>
      </Hero>

      {error && (
        <MessageBar intent="error">
          <MessageBarBody>Checkout couldn't start: {error.message}</MessageBarBody>
        </MessageBar>
      )}

      <SectionTitle icon={<TopSpeedRegular />} title="Plans" hint="3 tiers · billed monthly via Stripe" />
      <div className={s.grid}>
        {Object.values(DEV_API_TIERS).map((t) => (
          <Card key={t.tier} className={mergeClasses(s.tier, lift.lift, t.tier === 'growth' && s.featured)} appearance="outline">
            <CardHeader
              image={<span className={s.icon}>{TIER_ICON[t.tier]}</span>}
              header={<Subtitle1 as="h3">{t.name}</Subtitle1>}
              action={t.tier === 'growth' ? <StatusBadge tone="warning">Best value</StatusBadge> : undefined}
            />
            <span className={s.price}>
              ${t.priceUsd}
              <span className={s.per}>/mo</span>
            </span>
            <Body1>{formatNumber(t.quotaMonthly)} requests/mo</Body1>
            <Caption1 className={s.muted}>{t.ratePerMin} req/min · X-RateLimit headers</Caption1>
            <CardFooter>
              <Button
                appearance={t.tier === 'growth' ? 'primary' : 'secondary'}
                style={{ width: '100%' }}
                icon={pendingKey === t.tier ? <Spinner size="tiny" /> : <KeyRegular />}
                disabled={pendingKey !== null}
                onClick={() => choose(t.tier)}
              >
                Choose {t.name}
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>

      <SectionTitle icon={<KeyRegular />} title="Key status" hint="Current billing period" />
      <KeyStatus />

      <SectionTitle icon={<CodeRegular />} title="Endpoints" hint={`${DEV_ENDPOINTS.length} endpoints · OpenAPI 3.1`} />
      <div className={s.tableWrap}>
        <Table size="small" aria-label="API endpoints">
          <TableHeader>
            <TableRow>
              {['Method', 'Path', 'Returns'].map((h) => (
                <TableHeaderCell key={h} className={s.head}>
                  {h}
                </TableHeaderCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {DEV_ENDPOINTS.map((e) => (
              <TableRow key={e.path}>
                <TableCell>
                  <StatusBadge tone="brand">{e.method}</StatusBadge>
                </TableCell>
                <TableCell className={s.code}>{e.path}</TableCell>
                <TableCell>{e.returns}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Caption1 className={s.muted}>
        Spec: <a href="/api/v1/openapi.json">/api/v1/openapi.json</a> · errors follow {'{ error: { code, message, details } }'}
      </Caption1>
    </div>
  );
}
