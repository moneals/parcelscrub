import { useState, type FormEvent } from 'react';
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
  MessageBarBody,
  MessageBarTitle,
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
  AlertRegular,
  BuildingMultipleRegular,
  BuildingRegular,
  CheckmarkRegular,
  CityRegular,
  MailRegular,
  PersonSettingsRegular,
  ShieldTaskRegular,
} from '@fluentui/react-icons';
import type { WatchdogPlan } from '@shared/types/entities.js';
import { WATCHDOG_BUMP_TRIAL_DAYS, WATCHDOG_PLANS } from '@shared/domain/pricing.js';
import { portalRequestSchema } from '@shared/schemas/validation.js';
import { api, ApiError } from '../api';
import { useHeroButtonStyles, useLiftStyles } from '../components/buttonStyles';
import { Hero } from '../components/Hero';
import { SectionTitle } from '../components/SectionTitle';
import { StatusBadge } from '../components/StatusBadge';
import { ALERT_TRIGGERS } from '../content/static';
import { useCheckout } from '../hooks/useCheckout';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '18px' },
  grid: { display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))' },
  plan: { padding: '18px', gap: '12px' },
  featured: { border: `2px solid var(--ps-accent)`, boxShadow: 'var(--ps-elev-2)' },
  planIcon: {
    width: '40px',
    height: '40px',
    borderRadius: tokens.borderRadiusMedium,
    display: 'grid',
    placeItems: 'center',
    fontSize: '22px',
    backgroundColor: tokens.colorBrandBackground2,
    color: 'var(--ps-primary)',
  },
  price: { fontSize: '32px', fontWeight: 700, letterSpacing: '-0.02em' },
  per: { fontSize: '14px', fontWeight: 400, color: tokens.colorNeutralForeground3 },
  list: { margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '6px' },
  li: { display: 'flex', gap: '6px', alignItems: 'flex-start', '& svg': { color: tokens.colorPaletteGreenForeground1, marginTop: '3px', flexShrink: 0 } },
  muted: { color: tokens.colorNeutralForeground3 },
  tableWrap: {
    overflowX: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: 'var(--ps-elev-1)',
  },
  head: { backgroundColor: tokens.colorNeutralBackground2, fontWeight: 600 },
  portal: { padding: '18px', gap: '12px', maxWidth: '640px' },
  portalForm: { display: 'flex', gap: '10px', alignItems: 'flex-start', flexWrap: 'wrap' },
  portalField: { flex: '1 1 260px' },
});

const PLAN_ICON: Record<WatchdogPlan, JSX.Element> = {
  single: <BuildingRegular />,
  pro: <BuildingMultipleRegular />,
  portfolio: <CityRegular />,
};

function ManageSubscription() {
  const s = useStyles();
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<ApiError | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = portalRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldError('Enter the email you used at checkout');
      return;
    }
    setFieldError(null);
    setError(null);
    setStatus('sending');
    try {
      await api.openPortal(parsed.data);
      setStatus('sent');
    } catch (err) {
      setError(ApiError.from(err));
      setStatus('idle');
    }
  };

  return (
    <Card className={s.portal} appearance="outline" id="manage">
      <CardHeader
        image={<span className={s.planIcon}><PersonSettingsRegular /></span>}
        header={<Subtitle1 as="h3">Manage subscription</Subtitle1>}
        description={<Caption1 className={s.muted}>Update billing, change plan, or cancel anytime in the Stripe Customer Portal.</Caption1>}
      />
      {status === 'sent' ? (
        <MessageBar intent="success" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Magic link sent</MessageBarTitle>
            If {email} has a subscription, a secure portal link is on its way. It expires in 1 hour.
          </MessageBarBody>
        </MessageBar>
      ) : (
        <form className={s.portalForm} onSubmit={(e) => void submit(e)} noValidate>
          <Field
            className={s.portalField}
            label="Billing email"
            validationState={fieldError ? 'error' : 'none'}
            validationMessage={fieldError ?? undefined}
          >
            <Input
              type="email"
              value={email}
              placeholder="you@firm.com"
              contentBefore={<MailRegular />}
              onChange={(_, d) => {
                setEmail(d.value);
                if (fieldError) setFieldError(null);
              }}
            />
          </Field>
          <Button
            type="submit"
            appearance="secondary"
            style={{ marginTop: 26 }}
            icon={status === 'sending' ? <Spinner size="tiny" /> : <MailRegular />}
            disabled={status === 'sending'}
          >
            Email me a portal link
          </Button>
        </form>
      )}
      {error && (
        <MessageBar intent="error">
          <MessageBarBody>{error.message}</MessageBarBody>
        </MessageBar>
      )}
    </Card>
  );
}

export function WatchdogPage() {
  const s = useStyles();
  const lift = useLiftStyles();
  const heroBtn = useHeroButtonStyles();
  const { start, pendingKey, error } = useCheckout();
  useDocumentTitle('Watchdog — NYC building violation alerts');

  const startPlan = (plan: WatchdogPlan) => void start({ kind: 'watchdog', plan }, plan);
  const scrollToTriggers = () => document.getElementById('triggers')?.scrollIntoView({ behavior: 'smooth' });

  return (
    <div className={s.page}>
      <Hero
        eyebrow={`First ${WATCHDOG_BUMP_TRIAL_DAYS} days free when added to any Dossier`}
        title="Watchdog — know the day a violation hits your building"
        wide
        subtitle="Hourly checks across DOB, DOB NOW, OATH/ECB, HPD, 311 and Local Law filings. Email alerts the morning after a change."
        actions={
          <>
            <Button
              className={heroBtn.accent}
              icon={pendingKey === 'pro' ? <Spinner size="tiny" /> : <AlertRegular />}
              disabled={pendingKey !== null}
              onClick={() => startPlan('pro')}
            >
              Start Pro
            </Button>
            <Button className={heroBtn.ghost} icon={<ShieldTaskRegular />} onClick={scrollToTriggers}>
              See what triggers an alert
            </Button>
          </>
        }
      />

      {error && (
        <MessageBar intent="error">
          <MessageBarBody>Checkout couldn't start: {error.message}</MessageBarBody>
        </MessageBar>
      )}

      <SectionTitle icon={<BuildingMultipleRegular />} title="Monitoring plans" hint="3 plans · billed monthly via Stripe" />
      <div className={s.grid}>
        {(Object.values(WATCHDOG_PLANS)).map((p) => (
          <Card key={p.plan} className={mergeClasses(s.plan, lift.lift, p.plan === 'pro' && s.featured)} appearance="outline">
            <CardHeader
              image={<span className={s.planIcon}>{PLAN_ICON[p.plan]}</span>}
              header={<Subtitle1 as="h3">{p.name}</Subtitle1>}
              action={
                <StatusBadge tone={p.plan === 'pro' ? 'warning' : 'neutral'}>
                  {p.plan === 'pro' ? 'Most popular' : `${p.binCap} BIN${p.binCap > 1 ? 's' : ''}`}
                </StatusBadge>
              }
            />
            <span className={s.price}>
              ${p.priceUsd}
              <span className={s.per}>/mo</span>
            </span>
            <ul className={s.list}>
              {[`${p.binCap} BIN${p.binCap > 1 ? 's' : ''} monitored`, ...p.includes].map((t) => (
                <li key={t} className={s.li}>
                  <CheckmarkRegular aria-hidden="true" />
                  <Body1>{t}</Body1>
                </li>
              ))}
            </ul>
            <CardFooter>
              <Button
                appearance={p.plan === 'pro' ? 'primary' : 'secondary'}
                style={{ width: '100%' }}
                icon={pendingKey === p.plan ? <Spinner size="tiny" /> : <AlertRegular />}
                disabled={pendingKey !== null}
                onClick={() => startPlan(p.plan)}
              >
                Start {p.name}
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>

      <SectionTitle id="triggers" icon={<ShieldTaskRegular />} title="What triggers an alert" hint={`${ALERT_TRIGGERS.length} event types · checked hourly`} />
      <div className={s.tableWrap}>
        <Table size="small" aria-label="Alert triggers">
          <TableHeader>
            <TableRow>
              {['Event', 'Source', 'Example'].map((h) => (
                <TableHeaderCell key={h} className={s.head}>
                  {h}
                </TableHeaderCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ALERT_TRIGGERS.map((t) => (
              <TableRow key={t.event}>
                <TableCell>{t.event}</TableCell>
                <TableCell>{t.source}</TableCell>
                <TableCell>
                  <StatusBadge tone="neutral">{t.example}</StatusBadge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ManageSubscription />
    </div>
  );
}
