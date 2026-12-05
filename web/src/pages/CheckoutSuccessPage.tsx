import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Skeleton,
  SkeletonItem,
  Spinner,
  Subtitle1,
  Subtitle2,
  Toolbar,
  ToolbarButton,
  ToolbarDivider,
  tokens,
} from '@fluentui/react-components';
import {
  AlertRegular,
  ArrowDownloadRegular,
  ArrowLeftRegular,
  BracesRegular,
  CheckmarkCircleRegular,
  DocumentPdfRegular,
  KeyRegular,
  MailRegular,
  ReceiptRegular,
  SearchRegular,
  TableRegular,
} from '@fluentui/react-icons';
import type { OrderResponse } from '@shared/types/api.js';
import { emailSchema } from '@shared/schemas/validation.js';
import { WATCHDOG_BUMP_TRIAL_DAYS } from '@shared/domain/pricing.js';
import { api, ApiError } from '../api';
import { useRouterLink } from '../components/AppLink';
import { useLiftStyles } from '../components/buttonStyles';
import { SectionTitle } from '../components/SectionTitle';
import { CardGridSkeleton, EmptyState, ErrorState } from '../components/StateViews';
import { StatusBadge } from '../components/StatusBadge';
import { useCheckout } from '../hooks/useCheckout';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useApiQuery } from '../hooks/useInitialData';
import { formatBytes, formatNumber, formatUsdCents } from '../lib/format';

const POLL_MS = 3000;

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '18px' },
  receipt: { padding: '18px', gap: '10px', borderTop: '4px solid var(--ps-primary)', boxShadow: 'var(--ps-elev-2)' },
  muted: { color: tokens.colorNeutralForeground3 },
  grid: { display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' },
  file: { padding: '16px', gap: '10px' },
  fileIcon: {
    width: '40px',
    height: '40px',
    borderRadius: tokens.borderRadiusMedium,
    display: 'grid',
    placeItems: 'center',
    fontSize: '22px',
    backgroundColor: tokens.colorBrandBackground2,
    color: 'var(--ps-primary)',
  },
  skeleton: { display: 'flex', flexDirection: 'column', gap: '8px' },
  rendering: { display: 'inline-flex', alignItems: 'center', gap: '8px', color: tokens.colorNeutralForeground3 },
  toolbar: {
    flexWrap: 'wrap',
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: 'var(--ps-elev-1)',
    padding: '6px',
  },
  popover: { display: 'flex', flexDirection: 'column', gap: '10px', width: '300px' },
});

function ResendPopover({ orderId }: { orderId: string }) {
  const s = useStyles();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setFieldError('Enter the email used at checkout');
      return;
    }
    setFieldError(null);
    setError(null);
    setStatus('sending');
    try {
      await api.resendReport({ email: parsed.data, orderId });
      setStatus('sent');
    } catch (err) {
      setError(ApiError.from(err).message);
      setStatus('idle');
    }
  };

  return (
    <Popover open={open} onOpenChange={(_, d) => setOpen(d.open)} trapFocus withArrow>
      <PopoverTrigger disableButtonEnhancement>
        <ToolbarButton icon={<MailRegular />}>Resend links to my email</ToolbarButton>
      </PopoverTrigger>
      <PopoverSurface>
        {status === 'sent' ? (
          <MessageBar intent="success">
            <MessageBarBody>Links re-sent to {email}.</MessageBarBody>
          </MessageBar>
        ) : (
          <form className={s.popover} onSubmit={(e) => void submit(e)} noValidate>
            <Field
              label="Purchase email"
              validationState={fieldError ? 'error' : 'none'}
              validationMessage={fieldError ?? undefined}
            >
              <Input type="email" value={email} onChange={(_, d) => setEmail(d.value)} placeholder="you@firm.com" />
            </Field>
            {error && (
              <MessageBar intent="error">
                <MessageBarBody>{error}</MessageBarBody>
              </MessageBar>
            )}
            <Button type="submit" appearance="primary" icon={status === 'sending' ? <Spinner size="tiny" /> : <MailRegular />} disabled={status === 'sending'}>
              Resend download links
            </Button>
          </form>
        )}
      </PopoverSurface>
    </Popover>
  );
}

function OrderView({ data }: { data: OrderResponse }) {
  const s = useStyles();
  const lift = useLiftStyles();
  const { order, report } = data;
  const backTo = order.violationId ? `/issue/${order.violationId}` : order.bin ? `/building/${order.bin}` : '/';
  const backLink = useRouterLink(backTo);
  const devLink = useRouterLink('/developers');
  const { start, pendingKey, error } = useCheckout();
  const rendering = report.status === 'rendering';
  const hasReport = report.status !== 'none';
  const expires = report.links?.expiresAt;

  const heading =
    !hasReport
      ? `Payment received — your ${order.kind === 'devapi' ? 'API key is on its way' : 'subscription is active'}`
      : rendering
        ? 'Payment received — your dossier is being prepared'
        : report.status === 'failed'
          ? 'Payment received — we hit a problem generating your report'
          : 'Payment received — your dossier is ready';

  return (
    <div className={s.page}>
      <SectionTitle icon={<CheckmarkCircleRegular />} title={heading} hint={`Order ${order.orderNo}`} />
      <Card className={s.receipt}>
        <CardHeader
          image={<span className={s.fileIcon}><ReceiptRegular /></span>}
          header={<Subtitle1 as="h2">{order.productName}{order.subject ? ` · ${order.subject}` : ''}</Subtitle1>}
          action={<StatusBadge tone="success">Paid {formatUsdCents(order.amountUsd)}</StatusBadge>}
        />
        <Body1>
          Order {order.orderNo} · {order.productName}
          {order.subject ? ` · ${order.subject}` : ''} · {formatUsdCents(order.amountUsd)} · paid {order.paidAt}
        </Body1>
        <Caption1 className={s.muted}>
          Emailed to {order.emailMasked}
          {expires ? ` · Links expire ${expires}` : ''}
        </Caption1>
      </Card>

      {report.status === 'failed' && (
        <MessageBar intent="error" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Report generation failed</MessageBarTitle>
            We've been alerted and will email {order.emailMasked} when it's ready, or refund you in full.
          </MessageBarBody>
        </MessageBar>
      )}

      {hasReport && (
        <>
          <SectionTitle icon={<ArrowDownloadRegular />} title="Your downloads" hint="3 files · signed links" />
          <div className={s.grid}>
            <Card className={mergeClasses(s.file, lift.lift)} appearance="outline" aria-busy={rendering} aria-label={rendering ? 'Loading Dossier PDF' : 'Dossier PDF'}>
              <CardHeader
                image={<span className={s.fileIcon}><DocumentPdfRegular /></span>}
                header={<Subtitle2 as="h3">Dossier PDF</Subtitle2>}
                action={<StatusBadge tone={rendering ? 'warning' : 'success'}>{rendering ? 'Rendering' : 'Ready'}</StatusBadge>}
              />
              {rendering ? (
                <>
                  <Skeleton className={s.skeleton} aria-label="Rendering PDF">
                    <SkeletonItem size={12} />
                    <SkeletonItem size={12} style={{ width: '85%' }} />
                    <SkeletonItem size={12} style={{ width: '60%' }} />
                  </Skeleton>
                  <Caption1 className={s.rendering}>
                    <Spinner size="extra-tiny" /> Rendering your {report.pageCount ?? ''}-page PDF… usually under 30 seconds
                  </Caption1>
                </>
              ) : (
                <>
                  <Body1 className={s.muted}>Full unmasked report with scorecard, records, and Local Law exposure.</Body1>
                  <Caption1 className={s.muted}>
                    {report.pageCount ? `${report.pageCount} pages` : 'PDF'}
                    {report.sizes?.pdf ? ` · ${formatBytes(report.sizes.pdf)}` : ''}
                    {expires ? ` · Expires ${expires}` : ''}
                  </Caption1>
                  <CardFooter>
                    <Button appearance="primary" icon={<ArrowDownloadRegular />} as="a" href={report.links?.pdf} disabled={!report.links}>
                      Download PDF
                    </Button>
                  </CardFooter>
                </>
              )}
            </Card>
            <Card className={mergeClasses(s.file, lift.lift)} appearance="outline">
              <CardHeader
                image={<span className={s.fileIcon}><TableRegular /></span>}
                header={<Subtitle2 as="h3">Records CSV</Subtitle2>}
                action={<StatusBadge tone={report.links ? 'success' : 'warning'}>{report.links ? 'Ready' : 'Preparing'}</StatusBadge>}
              />
              <Body1 className={s.muted}>All public records{order.bin ? ` for BIN ${order.bin}` : ''} as a spreadsheet-ready file.</Body1>
              <Caption1 className={s.muted}>
                {report.rowCount !== undefined ? `${formatNumber(report.rowCount)} rows` : 'CSV'}
                {expires ? ` · Expires ${expires}` : ''}
              </Caption1>
              <CardFooter>
                <Button appearance="secondary" icon={<ArrowDownloadRegular />} as="a" href={report.links?.csv} disabled={!report.links}>
                  Download CSV
                </Button>
              </CardFooter>
            </Card>
            <Card className={mergeClasses(s.file, lift.lift)} appearance="outline">
              <CardHeader
                image={<span className={s.fileIcon}><BracesRegular /></span>}
                header={<Subtitle2 as="h3">Records JSON</Subtitle2>}
                action={<StatusBadge tone={report.links ? 'success' : 'warning'}>{report.links ? 'Ready' : 'Preparing'}</StatusBadge>}
              />
              <Body1 className={s.muted}>The same records in a structured format for your own tools.</Body1>
              <Caption1 className={s.muted}>
                Machine-readable{expires ? ` · Expires ${expires}` : ''}
              </Caption1>
              <CardFooter>
                <Button appearance="secondary" icon={<ArrowDownloadRegular />} as="a" href={report.links?.json} disabled={!report.links}>
                  Download JSON
                </Button>
              </CardFooter>
            </Card>
          </div>
        </>
      )}

      {error && (
        <MessageBar intent="error">
          <MessageBarBody>Checkout couldn't start: {error.message}</MessageBarBody>
        </MessageBar>
      )}

      <Toolbar className={s.toolbar} aria-label="Order actions">
        <ToolbarButton as="a" icon={<ArrowLeftRegular />} {...backLink}>
          {order.violationId ? 'Back to violation' : order.bin ? 'Back to building' : 'Back to search'}
        </ToolbarButton>
        {hasReport && <ResendPopover orderId={order.id} />}
        {order.kind === 'devapi' && (
          <ToolbarButton as="a" icon={<KeyRegular />} {...devLink}>
            Check key status
          </ToolbarButton>
        )}
        {hasReport && order.bin && (
          <>
            <ToolbarDivider />
            <ToolbarButton
              appearance="primary"
              icon={pendingKey ? <Spinner size="tiny" /> : <AlertRegular />}
              disabled={pendingKey !== null}
              onClick={() => void start({ kind: 'watchdog', plan: 'single', bin: order.bin, watchdogBump: true })}
            >
              Add Watchdog Single — first {WATCHDOG_BUMP_TRIAL_DAYS} days free
            </ToolbarButton>
          </>
        )}
      </Toolbar>
    </div>
  );
}

export function CheckoutSuccessPage() {
  const [params] = useSearchParams();
  const sessionId = params.get('session_id') ?? '';
  const searchLink = useRouterLink('/');
  const { state, retry } = useApiQuery(sessionId ? () => api.getOrder(sessionId) : null, sessionId);
  const [latest, setLatest] = useState<OrderResponse | null>(null);
  useDocumentTitle('Order confirmation');

  const base = state.status === 'data' ? state.data : null;
  const current = latest ?? base;

  useEffect(() => {
    setLatest(null);
  }, [base]);

  useEffect(() => {
    if (!current || current.report.status !== 'rendering') return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      api.getOrder(sessionId).then(
        (next) => {
          if (!cancelled) setLatest(next);
        },
        () => {
          /* transient poll failure — keep showing the rendering state and try again on next tick */
          if (!cancelled) setLatest((prev) => (prev ? { ...prev } : current));
        },
      );
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [current, sessionId]);

  if (!sessionId || (state.status === 'error' && state.error.status === 404)) {
    return (
      <EmptyState
        icon={<ReceiptRegular />}
        title="No order to show"
        body="This page shows your receipt and download links after checkout. If you just paid, check your email for the link — or search for the building again."
        action={
          <Button appearance="primary" icon={<SearchRegular />} as="a" {...searchLink}>
            Search a building
          </Button>
        }
      />
    );
  }
  if (state.status === 'loading') return <CardGridSkeleton count={3} label="Loading your order" />;
  if (state.status === 'error') return <ErrorState error={state.error} onRetry={retry} title="Couldn't load your order" />;
  return <OrderView data={current ?? state.data} />;
}
