import { useNavigate, useParams } from 'react-router-dom';
import {
  Body1,
  Caption1,
  Card,
  Link,
  makeStyles,
  Subtitle2,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  TabList,
  Title2,
  tokens,
} from '@fluentui/react-components';
import { DatabaseRegular, DocumentTextRegular, GavelRegular, PersonLockRegular, ShieldLockRegular } from '@fluentui/react-icons';
import { SectionTitle } from '../components/SectionTitle';
import { StatusBadge } from '../components/StatusBadge';
import { DATA_SOURCES, LEGAL_DOCS, type LegalDoc } from '../content/static';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { NotFoundPage } from './NotFoundPage';

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '920px' },
  tabs: { borderBottom: `1px solid ${tokens.colorNeutralStroke1}` },
  head: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
  h1: { margin: 0, display: 'inline-flex', alignItems: 'center', gap: '10px', '& svg': { color: 'var(--ps-primary)' } },
  muted: { color: tokens.colorNeutralForeground3 },
  card: { padding: '18px', gap: '8px', boxShadow: 'var(--ps-elev-1)' },
  intro: { padding: '16px', borderLeft: '4px solid var(--ps-primary)', fontSize: '15px' },
  tableWrap: {
    overflowX: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  th: { backgroundColor: tokens.colorNeutralBackground2, fontWeight: 600 },
});

const TABS: { doc: LegalDoc; label: string; icon: JSX.Element }[] = [
  { doc: 'terms', label: 'Terms of Service', icon: <GavelRegular /> },
  { doc: 'privacy', label: 'Privacy Policy', icon: <ShieldLockRegular /> },
  { doc: 'data-sources', label: 'Data Sources & Disclaimer', icon: <DatabaseRegular /> },
];

function isLegalDoc(v: string): v is LegalDoc {
  return v === 'terms' || v === 'privacy' || v === 'data-sources';
}

export function LegalPage() {
  const s = useStyles();
  const navigate = useNavigate();
  const { doc = 'terms' } = useParams();
  const valid = isLegalDoc(doc) ? doc : null;
  useDocumentTitle(valid ? LEGAL_DOCS[valid].title : 'Legal');
  if (!valid) return <NotFoundPage />;
  const content = LEGAL_DOCS[valid];

  return (
    <div className={s.page}>
      <TabList className={s.tabs} selectedValue={valid} onTabSelect={(_, d) => navigate(`/legal/${String(d.value)}`)} aria-label="Legal documents">
        {TABS.map((t) => (
          <Tab key={t.doc} value={t.doc} icon={t.icon}>
            {t.label}
          </Tab>
        ))}
      </TabList>

      <div className={s.head}>
        <Title2 as="h1" className={s.h1}>
          <DocumentTextRegular aria-hidden="true" />
          {content.title}
        </Title2>
        <Caption1 className={s.muted}>Last updated {content.updated}</Caption1>
      </div>

      <Card className={s.intro} appearance="filled-alternative">
        <Body1>{content.intro}</Body1>
      </Card>

      {valid === 'data-sources' && (
        <>
          <SectionTitle icon={<DatabaseRegular />} title="Source datasets" hint={`${DATA_SOURCES.length} NYC Open Data sources · refreshed hourly`} />
          <div className={s.tableWrap}>
            <Table size="small" aria-label="Source datasets">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell className={s.th}>Dataset</TableHeaderCell>
                  <TableHeaderCell className={s.th}>Dataset ID</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {DATA_SOURCES.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>{d.name}</TableCell>
                    <TableCell>
                      <Link href={`https://data.cityofnewyork.us/d/${d.id}`} target="_blank" rel="noreferrer">
                        <StatusBadge tone="neutral">{d.id}</StatusBadge>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {content.sections.map((sec) => (
        <Card key={sec.heading} className={s.card} appearance="outline">
          <Subtitle2 as="h2">
            {sec.heading === 'Personal names' ? <PersonLockRegular aria-hidden="true" /> : null} {sec.heading}
          </Subtitle2>
          <Body1>{sec.body}</Body1>
        </Card>
      ))}

      <Caption1 className={s.muted}>
        Questions or corrections: <Link href="mailto:privacy@parcelscrub.com">privacy@parcelscrub.com</Link>
      </Caption1>
    </div>
  );
}
