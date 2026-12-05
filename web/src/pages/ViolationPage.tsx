import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import {
  Body1,
  Breadcrumb,
  BreadcrumbButton,
  BreadcrumbDivider,
  BreadcrumbItem,
  Button,
  Card,
  makeStyles,
  Table,
  TableBody,
  TableCell,
  TableHeaderCell,
  TableRow,
  Title2,
  tokens,
} from '@fluentui/react-components';
import {
  GavelRegular,
  InfoRegular,
  SearchRegular,
  TaskListLtrRegular,
  WrenchRegular,
} from '@fluentui/react-icons';
import type { IssueResponse } from '@shared/types/api.js';
import { api } from '../api';
import { useRouterLink } from '../components/AppLink';
import { SectionTitle } from '../components/SectionTitle';
import { EmptyState, ErrorState, PageSkeleton } from '../components/StateViews';
import { StatusBadge, toneForStatus } from '../components/StatusBadge';
import { StepList } from '../components/StepList';
import { ViolationDossierCard } from '../components/ViolationDossierCard';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useInitialData } from '../hooks/useInitialData';
import { formatUsd } from '../lib/format';

export const useIssueStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '18px' },
  h1: { margin: 0, display: 'flex', alignItems: 'center', gap: '10px', letterSpacing: '-0.015em', '& svg': { color: 'var(--ps-primary)', flexShrink: 0 } },
  badges: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  twoCol: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 3fr) minmax(300px, 2fr)',
    gap: '20px',
    alignItems: 'start',
    '@media (max-width: 900px)': { gridTemplateColumns: '1fr' },
  },
  col: { display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 },
  factsWrap: {
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: 'var(--ps-elev-1)',
    overflow: 'hidden',
  },
  th: { width: '160px', fontWeight: 600, color: tokens.colorNeutralForeground3, backgroundColor: tokens.colorNeutralBackground2 },
  plain: {
    padding: '16px',
    borderLeft: '4px solid var(--ps-primary)',
    fontSize: '15px',
    lineHeight: 1.55,
  },
  sticky: { position: 'sticky', top: '120px', '@media (max-width: 900px)': { position: 'static' } },
});

function ViolationView({ data }: { data: IssueResponse }) {
  const s = useIssueStyles();
  const { violation: v, code, building, tiers } = data;
  const buildingLink = useRouterLink(building.canonicalPath);
  const boroughLink = useRouterLink(`/?q=${encodeURIComponent(building.borough)}`);
  const recordLabel = `${v.source.toUpperCase()} ${v.recordNo}`;

  const facts: [string, ReactNode][] = [
    ['Infraction', code ? `AC §${code.code} ${code.title}` : v.description],
    ['Issued', v.issueDate],
  ];
  if (v.hearing?.date) facts.push(['Hearing', `${v.hearing.date}${v.hearing.location ? ` (${v.hearing.location})` : ''}`]);
  if (v.hearing?.result) facts.push(['Result', <StatusBadge key="r" tone={toneForStatus(v.hearing.result)}>{v.hearing.result}</StatusBadge>]);
  if (v.penaltyUsd !== undefined) facts.push(['Penalty', formatUsd(v.penaltyUsd)]);
  if (v.balanceDueUsd !== undefined) facts.push(['Balance due', <strong key="b">{formatUsd(v.balanceDueUsd)}</strong>]);
  if (v.class) facts.push(['Class', v.class]);

  return (
    <div className={s.page}>
      <Breadcrumb aria-label="Breadcrumb" size="small">
        <BreadcrumbItem>
          <BreadcrumbButton as="a" {...boroughLink}>
            {building.borough}
          </BreadcrumbButton>
        </BreadcrumbItem>
        <BreadcrumbDivider />
        <BreadcrumbItem>
          <BreadcrumbButton as="a" {...buildingLink}>
            {building.addressLine} (BIN {building.bin})
          </BreadcrumbButton>
        </BreadcrumbItem>
        <BreadcrumbDivider />
        <BreadcrumbItem>
          <BreadcrumbButton current>{recordLabel}</BreadcrumbButton>
        </BreadcrumbItem>
      </Breadcrumb>

      <Title2 as="h1" className={s.h1}>
        <GavelRegular aria-hidden="true" />
        {v.source === 'ecb' ? 'ECB' : v.sourceLabel} Violation {v.recordNo} — {v.description}
      </Title2>
      <div className={s.badges}>
        <StatusBadge tone={toneForStatus(v.status)} size="large">
          {v.status}
        </StatusBadge>
        <StatusBadge tone="neutral" size="large">
          {v.sourceLabel}
        </StatusBadge>
        {code && (
          <StatusBadge tone="neutral" size="large">
            AC §{code.code}
          </StatusBadge>
        )}
      </div>

      <div className={s.twoCol}>
        <div className={s.col}>
          <SectionTitle icon={<TaskListLtrRegular />} title="Violation facts" hint={`Source: ${v.sourceLabel}`} />
          <div className={s.factsWrap}>
            <Table size="small" aria-label="Violation facts">
              <TableBody>
                {facts.map(([k, val]) => (
                  <TableRow key={k}>
                    <TableHeaderCell className={s.th} scope="row">
                      {k}
                    </TableHeaderCell>
                    <TableCell>{val}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {code && (
            <>
              <SectionTitle icon={<InfoRegular />} title="What this means" hint="Plain English" />
              <Card className={s.plain} appearance="filled-alternative">
                <Body1>{code.plainEnglish}</Body1>
              </Card>
            </>
          )}
        </div>
        <div className={s.sticky}>
          <ViolationDossierCard tiers={tiers} violationId={v.id} recordLabel={recordLabel} />
          <Button appearance="subtle" as="a" {...buildingLink} style={{ marginTop: 8 }}>
            View building record
          </Button>
        </div>
      </div>

      {code && code.cure.length > 0 && (
        <>
          <SectionTitle icon={<WrenchRegular />} title="How to cure it" hint={`${code.cure.length} steps`} />
          <StepList steps={code.cure} />
        </>
      )}
    </div>
  );
}

export function ViolationPage() {
  const { violationId = '' } = useParams();
  const searchLink = useRouterLink('/');
  const { state, retry } = useInitialData(
    'issue',
    (d) => d.violation.id === violationId,
    () => api.getIssue(violationId),
    violationId,
  );
  const data = state.status === 'data' ? state.data : null;
  useDocumentTitle(
    data ? `${data.violation.sourceLabel} ${data.violation.recordNo} — ${data.violation.description} at ${data.building.addressLine}` : 'Violation',
  );

  if (state.status === 'loading') return <PageSkeleton label="Loading violation" />;
  if (state.status === 'error') {
    if (state.error.status === 404) {
      return (
        <EmptyState
          icon={<GavelRegular />}
          title="We couldn't find that violation"
          body={`No DOB, ECB, OATH or HPD record matches “${violationId}”. Search by building address or the violation number on your notice.`}
          action={
            <Button appearance="primary" icon={<SearchRegular />} as="a" {...searchLink}>
              Search violations
            </Button>
          }
        />
      );
    }
    return <ErrorState error={state.error} onRetry={retry} title="Couldn't load this violation" />;
  }
  return <ViolationView data={state.data} />;
}
