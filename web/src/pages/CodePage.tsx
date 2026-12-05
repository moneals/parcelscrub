import { useParams } from 'react-router-dom';
import { Body1, Button, Card, Title2 } from '@fluentui/react-components';
import { BookRegular, InfoRegular, SearchRegular, WrenchRegular } from '@fluentui/react-icons';
import type { CodeResponse } from '@shared/types/api.js';
import { api } from '../api';
import { useRouterLink } from '../components/AppLink';
import { SectionTitle } from '../components/SectionTitle';
import { EmptyState, ErrorState, PageSkeleton } from '../components/StateViews';
import { StatusBadge } from '../components/StatusBadge';
import { StepList } from '../components/StepList';
import { ViolationDossierCard } from '../components/ViolationDossierCard';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useInitialData } from '../hooks/useInitialData';
import { formatUsd } from '../lib/format';
import { LocalLawGuideView } from './LocalLawGuidePage';
import { useIssueStyles } from './ViolationPage';

function CodeView({ data }: { data: CodeResponse }) {
  const s = useIssueStyles();
  const d = data.detail;
  const title = d ? `${d.label} — ${d.title}` : data.code;
  return (
    <div className={s.page}>
      <Title2 as="h1" className={s.h1}>
        <BookRegular aria-hidden="true" />
        {title}
      </Title2>
      {d && (
        <div className={s.badges}>
          <StatusBadge tone="neutral" size="large">
            {d.agency}
          </StatusBadge>
          {d.typicalPenaltyUsd !== undefined && (
            <StatusBadge tone="warning" size="large">
              Typical penalty {formatUsd(d.typicalPenaltyUsd)}
            </StatusBadge>
          )}
          {d.recordCount !== undefined && (
            <StatusBadge tone="neutral" size="large">
              {d.recordCount.toLocaleString('en-US')} on file
            </StatusBadge>
          )}
        </div>
      )}
      <div className={s.twoCol}>
        <div className={s.col}>
          <SectionTitle icon={<InfoRegular />} title="What this means" hint="Plain English" />
          <Card className={s.plain} appearance="filled-alternative">
            <Body1>{data.plainEnglish}</Body1>
          </Card>
          {data.cure.length > 0 && (
            <>
              <SectionTitle icon={<WrenchRegular />} title="How to cure it" hint={`${data.cure.length} steps`} />
              <StepList steps={data.cure} />
            </>
          )}
        </div>
        {data.tiers.length > 0 && (
          <div className={s.sticky}>
            <ViolationDossierCard tiers={data.tiers} recordLabel={`a ${d?.label ?? data.code} violation`} />
          </div>
        )}
      </div>
    </div>
  );
}

export function CodePage() {
  const { code = '' } = useParams();
  const searchLink = useRouterLink('/');
  const { state, retry } = useInitialData('code', (d) => d.code === code, () => api.getCode(code), code);
  const data = state.status === 'data' ? state.data : null;
  useDocumentTitle(data ? (data.guide?.title ?? `${data.detail?.label ?? data.code} — ${data.detail?.title ?? 'violation code'}`) : `Code ${code}`);

  if (state.status === 'loading') return <PageSkeleton label="Loading code" />;
  if (state.status === 'error') {
    if (state.error.status === 404) {
      return (
        <EmptyState
          icon={<BookRegular />}
          title={`No explainer for code “${code}” yet`}
          body="Search by the violation number on your notice to see the plain-English explanation for that specific record."
          action={
            <Button appearance="primary" icon={<SearchRegular />} as="a" {...searchLink}>
              Search by violation number
            </Button>
          }
        />
      );
    }
    return <ErrorState error={state.error} onRetry={retry} title="Couldn't load this code" />;
  }
  return state.data.guide ? <LocalLawGuideView guide={state.data.guide} /> : <CodeView data={state.data} />;
}
