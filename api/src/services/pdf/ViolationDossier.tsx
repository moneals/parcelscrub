import { Document, Page, Text, View } from '@react-pdf/renderer';
import type { ViolationDossierData } from '../interfaces/IReportRenderer.js';
import { titleCase } from '../../../../shared/domain/slug.js';
import { VIOLATION_DOSSIER_TIERS } from '../../../../shared/domain/pricing.js';
import { Footer, styles } from './BuildingDossier.js';

const usd = (n?: number) => (n == null ? '—' : `$${n.toLocaleString('en-US')}`);

export function ViolationDossier({ data }: { data: ViolationDossierData }) {
  const { violation: v, building: b, code, tier, summary } = data;
  const address = titleCase(`${b.address.houseNo} ${b.address.street}`);
  return (
    <Document title={`Violation Resolution Dossier — ${v.sourceId}`} author="parcelscrub">
      <Page size="LETTER" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.brand}>PARCELSCRUB · VIOLATION RESOLUTION DOSSIER (${tier} · {VIOLATION_DOSSIER_TIERS[tier].name})</Text>
          <Text style={styles.h1}>
            {v.source.toUpperCase()} {v.sourceId} at {address}
          </Text>
          <Text>BIN {b.bin} · Issued {v.issueDate} · Status {v.status}</Text>
        </View>

        <Text style={styles.h2}>Infraction</Text>
        <Text>{v.code ? `${v.code} — ` : ''}{v.description}</Text>
        <Text>Penalty {usd(v.penaltyUsd)} · Balance due {usd(v.balanceDueUsd)}</Text>

        {code && (
          <>
            <Text style={styles.h2}>Plain English</Text>
            <Text>{code.plainEnglish}</Text>
            <Text style={styles.h2}>Cure steps</Text>
            {code.typicalCure.map((step, i) => (
              <Text key={step}>
                {i + 1}. {step}
              </Text>
            ))}
          </>
        )}

        {tier >= 29 && (
          <>
            <Text style={styles.h2}>Hearing history</Text>
            <Text>
              Hearing {v.hearing?.date ?? 'not scheduled'} {v.hearing?.location ? `(${v.hearing.location})` : ''} · Result{' '}
              {v.hearing?.result ?? 'pending'}
            </Text>
          </>
        )}

        {tier >= 39 && (
          <>
            <Text style={styles.h2}>Lien & stop-work analysis</Text>
            <Text>
              Unpaid balances on ECB/OATH penalties can be docketed as judgments against the property.
              {(v.balanceDueUsd ?? 0) > 0 ? ` Current exposure: ${usd(v.balanceDueUsd)}.` : ' No open balance.'}
            </Text>
            <Text>
              Stop work order: {summary?.swo.active ? `ACTIVE since ${summary.swo.since ?? 'n/a'}` : 'none active'} · Vacate
              order: {summary?.vacate.active ? 'ACTIVE' : 'none active'}
            </Text>
          </>
        )}

        <Footer orderNo={data.orderNo} generatedAt={data.generatedAt} />
      </Page>
    </Document>
  );
}
