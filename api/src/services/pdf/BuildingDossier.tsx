import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { BuildingDossierData } from '../interfaces/IReportRenderer.js';
import { formatBbl, titleCase } from '../../../../shared/domain/slug.js';
import { titleAlertHeadline } from '../../../../shared/domain/titleAlert.js';
import { isOpenComplaint, isOpenPermit, isOpenViolation } from '../../../../shared/domain/recordStatus.js';

export const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 9, fontFamily: 'Helvetica', color: '#14202E' },
  header: { backgroundColor: '#1B365D', color: '#FFFFFF', padding: 12, marginBottom: 12 },
  brand: { fontSize: 10, letterSpacing: 1 },
  h1: { fontSize: 16, marginTop: 4 },
  muted: { color: '#5E6B7A' },
  h2: { fontSize: 12, marginTop: 14, marginBottom: 6, color: '#1B365D' },
  alert: { borderLeft: '3pt solid #E09F1F', backgroundColor: '#FDF6E7', padding: 8, marginTop: 8 },
  danger: { borderLeft: '3pt solid #C50F1F', backgroundColor: '#FDE7E9', padding: 8, marginTop: 8 },
  row: { flexDirection: 'row', borderBottom: '0.5pt solid #D9DEE5', paddingVertical: 3 },
  th: { fontFamily: 'Helvetica-Bold' },
  kpis: { flexDirection: 'row', gap: 6 },
  kpi: { flex: 1, border: '0.5pt solid #D9DEE5', padding: 6 },
  kpiValue: { fontSize: 14, fontFamily: 'Helvetica-Bold' },
  footer: { position: 'absolute', bottom: 18, left: 36, right: 36, fontSize: 7, color: '#5E6B7A' },
});

const usd = (n?: number) => (n == null ? '—' : `$${n.toLocaleString('en-US')}`);

/** Closed/historical rows per PDF section; open rows are always listed in full. Full history ships in CSV/JSON. */
export const PDF_CLOSED_ROWS_PER_SECTION = 50;

export interface PdfSection<T> {
  rows: T[];
  open: number;
  closedShown: number;
  closedTotal: number;
}

export function pdfSection<T>(items: T[], isOpen: (t: T) => boolean, dateOf: (t: T) => string): PdfSection<T> {
  const sorted = [...items].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const open = sorted.filter(isOpen);
  const closed = sorted.filter((t) => !isOpen(t));
  const closedShown = closed.slice(0, PDF_CLOSED_ROWS_PER_SECTION);
  return { rows: [...open, ...closedShown], open: open.length, closedShown: closedShown.length, closedTotal: closed.length };
}

function SectionTitle({ title, section }: { title: string; section: PdfSection<unknown> }) {
  const omitted = section.closedTotal - section.closedShown;
  return (
    <View>
      <Text style={styles.h2}>
        {title} — {section.open} open, {section.closedTotal} closed
      </Text>
      {omitted > 0 && (
        <Text style={styles.muted}>
          All open items plus the {section.closedShown} most recent closed items are listed. The full history ({omitted} more) is
          in the CSV/JSON export delivered with this report.
        </Text>
      )}
    </View>
  );
}

function Cell({ w, children, bold }: { w: number; children: string; bold?: boolean }) {
  return <Text style={[{ width: `${w}%` }, bold ? styles.th : {}]}>{children}</Text>;
}

export function Footer({ orderNo, generatedAt }: { orderNo: string; generatedAt: string }) {
  return (
    <Text
      style={styles.footer}
      fixed
      render={({ pageNumber, totalPages }) =>
        `parcelscrub · Order ${orderNo} · Public records from NYC Open Data as of ${generatedAt.slice(0, 10)}; not legal advice. · Page ${pageNumber} of ${totalPages}`
      }
    />
  );
}

export function BuildingDossier({ data }: { data: BuildingDossierData }) {
  const { building: b, summary: s } = data;
  const address = titleCase(`${b.address.houseNo} ${b.address.street}`);
  const violations = pdfSection(data.violations, isOpenViolation, (v) => v.issueDate ?? '');
  const permits = pdfSection(data.permits, (p) => isOpenPermit(p, new Date(data.generatedAt)), (p) => p.filedAt ?? p.issuedAt ?? '');
  const complaints = pdfSection(data.complaints, isOpenComplaint, (c) => c.receivedAt ?? '');
  const footer = <Footer orderNo={data.orderNo} generatedAt={data.generatedAt} />;
  return (
    <Document title={`Building Dossier — ${address} (BIN ${b.bin})`} author="parcelscrub">
      <Page size="LETTER" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.brand}>PARCELSCRUB · BUILDING DOSSIER</Text>
          <Text style={styles.h1}>
            {address}, {b.borough} NY {b.address.zip}
          </Text>
          <Text>
            BIN {b.bin} · BBL {formatBbl(b.bbl)} · Block {b.block} / Lot {b.lot}
          </Text>
        </View>

        {s.swo.active && (
          <View style={styles.danger}>
            <Text>
              {s.swo.scope === 'partial' ? 'PARTIAL ' : ''}STOP WORK ORDER — issued {s.swo.since ?? 'n/a'}
              {s.swo.reason ? ` (${s.swo.reason})` : ''}
            </Text>
          </View>
        )}
        {s.vacate.active && (
          <View style={styles.danger}>
            <Text>VACATE ORDER — {s.vacate.source ?? 'source n/a'} {s.vacate.since ?? ''}</Text>
          </View>
        )}
        <View style={styles.alert}>
          <Text>Title Alert ({s.titleAlert.level}): {titleAlertHeadline(s)}</Text>
          {s.titleAlert.reasons.map((r) => (
            <Text key={r}>• {r}</Text>
          ))}
        </View>

        <Text style={styles.h2}>Scorecard</Text>
        <View style={styles.kpis}>
          {[
            ['Open DOB violations', String(s.dob.open)],
            ['Unresolved OATH/ECB', `${s.ecb.unresolved} (${usd(s.ecb.unpaidUsd)})`],
            ['Open permits', String(s.permits.open)],
            ['HPD open (Class C)', `${s.hpd.openA + s.hpd.openB + s.hpd.openC} (${s.hpd.openC})`],
          ].map(([label, value]) => (
            <View key={label} style={styles.kpi}>
              <Text style={styles.muted}>{label}</Text>
              <Text style={styles.kpiValue}>{value}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.h2}>Local Law compliance</Text>
        {Object.values(s.localLaw).map((ll) => (
          <Text key={ll.law}>• {ll.label}</Text>
        ))}

        <Text style={styles.h2}>Certificates of Occupancy</Text>
        {data.certificates.length === 0 ? (
          <Text style={styles.muted}>No Certificates of Occupancy on file.</Text>
        ) : (
          data.certificates.map((c) => (
            <Text key={c._id}>
              • {c.type} CO issued {c.issuedAt} {c.occupancy ? `— ${c.occupancy}` : ''}
            </Text>
          ))
        )}
        {footer}
      </Page>

      <Page size="LETTER" style={styles.page}>
        <SectionTitle title="Violations" section={violations} />
        <View style={styles.row} fixed>
          <Cell w={12} bold>Date</Cell>
          <Cell w={10} bold>Source</Cell>
          <Cell w={16} bold>Record</Cell>
          <Cell w={40} bold>Description</Cell>
          <Cell w={11} bold>Status</Cell>
          <Cell w={11} bold>Balance</Cell>
        </View>
        {violations.rows.map((v) => (
          <View key={v._id} style={styles.row} wrap={false}>
            <Cell w={12}>{v.issueDate}</Cell>
            <Cell w={10}>{v.source.toUpperCase()}</Cell>
            <Cell w={16}>{v.sourceId}</Cell>
            <Cell w={40}>{v.description}</Cell>
            <Cell w={11}>{v.status}</Cell>
            <Cell w={11}>{usd(v.balanceDueUsd)}</Cell>
          </View>
        ))}
        {footer}
      </Page>

      <Page size="LETTER" style={styles.page}>
        <SectionTitle title="Permits & jobs" section={permits} />
        {permits.rows.map((p) => (
          <View key={p._id} style={styles.row} wrap={false}>
            <Cell w={14}>{p.filedAt ?? '—'}</Cell>
            <Cell w={22}>{p._id.split(':')[1] ?? p._id}</Cell>
            <Cell w={40}>{[p.jobType, p.workType, p.description].filter(Boolean).join(' · ')}</Cell>
            <Cell w={24}>{p.status}</Cell>
          </View>
        ))}
        {footer}
      </Page>

      <Page size="LETTER" style={styles.page}>
        <SectionTitle title="Complaints" section={complaints} />
        {complaints.rows.map((c) => (
          <View key={c._id} style={styles.row} wrap={false}>
            <Cell w={14}>{c.receivedAt.slice(0, 10)}</Cell>
            <Cell w={10}>{c.source.toUpperCase()}</Cell>
            <Cell w={50}>{c.category}</Cell>
            <Cell w={26}>{c.status}</Cell>
          </View>
        ))}
        {footer}
      </Page>
    </Document>
  );
}
