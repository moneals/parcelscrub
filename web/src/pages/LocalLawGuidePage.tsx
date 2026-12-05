import { useNavigate, useParams } from 'react-router-dom';
import {
  Body1,
  Button,
  Caption1,
  Card,
  CardHeader,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Subtitle2,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  TabList,
  tokens,
} from '@fluentui/react-components';
import {
  AlertRegular,
  BookRegular,
  CalendarRegular,
  CheckmarkCircleRegular,
  ClipboardTaskListLtrRegular,
  SearchRegular,
  ShieldCheckmarkRegular,
} from '@fluentui/react-icons';
import type { LocalLawGuide } from '@shared/types/api.js';
import type { LocalLaw } from '@shared/types/entities.js';
import { localLawSchema } from '@shared/schemas/validation.js';
import { api } from '../api';
import { useRouterLink } from '../components/AppLink';
import { useHeroButtonStyles, useLiftStyles } from '../components/buttonStyles';
import { Hero } from '../components/Hero';
import { SectionTitle } from '../components/SectionTitle';
import { EmptyState, ErrorState, PageSkeleton } from '../components/StateViews';
import { StatusBadge, toneForStatus } from '../components/StatusBadge';
import { StepList } from '../components/StepList';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useInitialData } from '../hooks/useInitialData';

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '18px' },
  lawTabs: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: tokens.borderRadiusMedium,
    padding: '2px',
    '& .fui-Tab': { color: 'rgba(255,255,255,0.85)' },
    '& .fui-Tab:hover .fui-Tab__content': { color: '#FFFFFF' },
    '& .fui-Tab[aria-selected="true"] .fui-Tab__content': { color: '#FFFFFF', fontWeight: 600 },
    '& .fui-Tab .fui-Tab__icon': { color: 'inherit' },
  },
  tableWrap: {
    overflowX: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: 'var(--ps-elev-1)',
  },
  head: { backgroundColor: tokens.colorNeutralBackground2, fontWeight: 600 },
  grid: { display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' },
  statusCard: { padding: '14px', gap: '8px' },
  muted: { color: tokens.colorNeutralForeground2 },
});

const LAWS: { law: LocalLaw; label: string; category: string }[] = [
  { law: 'll11', label: 'LL11 / FISP', category: 'Facades' },
  { law: 'll126', label: 'LL126', category: 'Parking structures' },
  { law: 'll152', label: 'LL152', category: 'Gas piping' },
  { law: 'll97', label: 'LL97', category: 'Carbon emissions' },
];

const APPLIES_HEADER: Record<LocalLaw, string> = {
  ll11: 'Block number ending in',
  ll126: 'Applies to',
  ll152: 'Community districts',
  ll97: 'Applies to',
};

const SUBCYCLE_HEADER: Record<LocalLaw, string> = {
  ll11: 'Sub-cycle',
  ll126: 'Sub-cycle',
  ll152: 'Due year',
  ll97: 'Compliance period',
};

export function LocalLawGuideView({ guide }: { guide: LocalLawGuide }) {
  const s = useStyles();
  const lift = useLiftStyles();
  const heroBtn = useHeroButtonStyles();
  const navigate = useNavigate();
  const watchdogLink = useRouterLink('/watchdog');
  const searchLink = useRouterLink('/');
  const meta = LAWS.find((l) => l.law === guide.law);

  return (
    <div className={s.page}>
      <Hero
        top={
          <TabList
            className={s.lawTabs}
            size="small"
            selectedValue={guide.law}
            onTabSelect={(_, d) => navigate(`/issue/local-law/${String(d.value)}`)}
            aria-label="Local Law guides"
          >
            {LAWS.map((l) => (
              <Tab key={l.law} value={l.law} icon={<BookRegular />}>
                {l.label}
              </Tab>
            ))}
          </TabList>
        }
        eyebrow={`NYC Local Law Guide · ${meta?.category ?? 'Compliance'}`}
        title={guide.title}
        wide
        subtitle={guide.summary}
        actions={
          <>
            <Button as="a" className={heroBtn.accent} icon={<AlertRegular />} {...watchdogLink}>
              Watch my building's deadline
            </Button>
            <Button as="a" className={heroBtn.ghost} icon={<SearchRegular />} {...searchLink}>
              Look up my building's status
            </Button>
          </>
        }
      />

      <SectionTitle icon={<CalendarRegular />} title={guide.law === 'll11' ? 'Cycle 10 filing windows' : 'Filing windows'} hint={`${guide.cycles.length} sub-cycles`} />
      <div className={s.tableWrap}>
        <Table size="small" aria-label={`${guide.shortName} filing windows`}>
          <TableHeader>
            <TableRow>
              <TableHeaderCell className={s.head}>{SUBCYCLE_HEADER[guide.law]}</TableHeaderCell>
              <TableHeaderCell className={s.head}>{APPLIES_HEADER[guide.law]}</TableHeaderCell>
              <TableHeaderCell className={s.head}>Filing window</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {guide.cycles.map((c) => (
              <TableRow key={c.subCycle}>
                <TableCell>
                  <StatusBadge tone="brand">{c.subCycle}</StatusBadge>
                </TableCell>
                <TableCell>{c.appliesTo}</TableCell>
                <TableCell>{c.window}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <SectionTitle icon={<ShieldCheckmarkRegular />} title="Report statuses" hint={`${guide.statuses.length} outcomes`} />
      <div className={s.grid}>
        {guide.statuses.map((st) => (
          <Card key={st.label} className={mergeClasses(s.statusCard, lift.lift)} appearance="outline">
            <CardHeader
              header={<Subtitle2 as="h3">{st.label}</Subtitle2>}
              action={<StatusBadge tone={toneForStatus(st.label)}>{st.label}</StatusBadge>}
            />
            <Body1 className={s.muted}>{st.meaning}</Body1>
          </Card>
        ))}
      </div>

      <SectionTitle icon={<ClipboardTaskListLtrRegular />} title="Compliance checklist" hint={`${guide.checklist.length} steps`} />
      <StepList steps={guide.checklist} checklist />

      <MessageBar intent="warning" layout="multiline">
        <MessageBarBody>
          <MessageBarTitle>Penalties</MessageBarTitle>
          {guide.penalties}
        </MessageBarBody>
      </MessageBar>
      <Caption1 className={s.muted}>
        <CheckmarkCircleRegular aria-hidden="true" /> Summary only — not legal advice. Confirm deadlines with DOB before filing.
      </Caption1>
    </div>
  );
}

export function LocalLawGuidePage() {
  const { law = '' } = useParams();
  const parsed = localLawSchema.safeParse(law.toLowerCase());
  const valid = parsed.success ? parsed.data : null;
  const searchLink = useRouterLink('/issue/local-law/ll11');
  const { state, retry } = useInitialData(
    'localLaw',
    (d) => d.code === valid && d.guide !== null,
    () => api.getCode(valid ?? law),
    law,
  );
  const guide = state.status === 'data' ? state.data.guide : null;
  useDocumentTitle(guide ? guide.title : 'Local Law guide');

  if (!valid || (state.status === 'error' && state.error.status === 404) || (state.status === 'data' && !state.data.guide)) {
    return (
      <EmptyState
        icon={<BookRegular />}
        title="No guide for that Local Law yet"
        body="We cover LL11 / FISP (facades), LL126 (parking structures), LL152 (gas piping) and LL97 (carbon emissions)."
        action={
          <Button appearance="primary" icon={<BookRegular />} as="a" {...searchLink}>
            Open the LL11 / FISP guide
          </Button>
        }
      />
    );
  }
  if (state.status === 'loading') return <PageSkeleton label="Loading guide" />;
  if (state.status === 'error') return <ErrorState error={state.error} onRetry={retry} title="Couldn't load this guide" />;
  return state.data.guide ? <LocalLawGuideView guide={state.data.guide} /> : null;
}
