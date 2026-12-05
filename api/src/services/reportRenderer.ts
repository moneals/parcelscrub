import type {
  BuildingDossierData,
  IReportRenderer,
  RenderedReport,
  ViolationDossierData,
} from './interfaces/IReportRenderer.js';

const csvCell = (v: unknown): string => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(rows: Array<Record<string, unknown>>, columns: string[]): string {
  return [columns.join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(','))].join('\r\n');
}

/**
 * Report renderer. `@react-pdf/renderer` and the dossier components are lazily imported so cold starts of
 * every other function stay small (plan R2).
 */
export class ReactPdfReportRenderer implements IReportRenderer {
  async renderBuilding(data: BuildingDossierData): Promise<RenderedReport> {
    const [{ renderToBuffer }, { createElement }, { BuildingDossier }] = await Promise.all([
      import('@react-pdf/renderer'),
      import('react'),
      import('./pdf/BuildingDossier.js'),
    ]);
    const pdf = await renderToBuffer(createElement(BuildingDossier, { data }) as Parameters<typeof renderToBuffer>[0]);
    const rows: Array<Record<string, unknown>> = [
      ...data.violations.map((v) => ({
        type: 'violation',
        source: v.source,
        record: v.sourceId,
        date: v.issueDate,
        description: v.description,
        status: v.status,
        amountUsd: v.balanceDueUsd ?? v.penaltyUsd ?? '',
      })),
      ...data.permits.map((p) => ({
        type: 'permit',
        source: p.source,
        record: p._id.split(':')[1] ?? p._id,
        date: p.filedAt ?? '',
        description: [p.jobType, p.workType, p.description].filter(Boolean).join(' · '),
        status: p.status,
        amountUsd: '',
      })),
      ...data.complaints.map((c) => ({
        type: 'complaint',
        source: c.source,
        record: c._id.split(':')[1] ?? c._id,
        date: c.receivedAt.slice(0, 10),
        description: c.category,
        status: c.status,
        amountUsd: '',
      })),
    ];
    const json = JSON.stringify(
      {
        orderNo: data.orderNo,
        generatedAt: data.generatedAt,
        building: data.building,
        summary: data.summary,
        violations: data.violations.map(({ raw: _raw, ...v }) => v),
        permits: data.permits,
        complaints: data.complaints,
        certificates: data.certificates,
        localLawFilings: data.filings,
      },
      null,
      2,
    );
    return {
      pdf,
      csv: toCsv(rows, ['type', 'source', 'record', 'date', 'description', 'status', 'amountUsd']),
      json,
      rowCount: rows.length,
    };
  }

  async renderViolation(data: ViolationDossierData): Promise<RenderedReport> {
    const [{ renderToBuffer }, { createElement }, { ViolationDossier }] = await Promise.all([
      import('@react-pdf/renderer'),
      import('react'),
      import('./pdf/ViolationDossier.js'),
    ]);
    const pdf = await renderToBuffer(createElement(ViolationDossier, { data }) as Parameters<typeof renderToBuffer>[0]);
    const { raw: _raw, ...violation } = data.violation;
    const row = {
      source: violation.source,
      record: violation.sourceId,
      bin: violation.bin,
      issueDate: violation.issueDate,
      code: violation.code ?? '',
      description: violation.description,
      status: violation.status,
      penaltyUsd: violation.penaltyUsd ?? '',
      balanceDueUsd: violation.balanceDueUsd ?? '',
      hearingDate: violation.hearing?.date ?? '',
      hearingResult: violation.hearing?.result ?? '',
    };
    return {
      pdf,
      csv: toCsv([row], Object.keys(row)),
      json: JSON.stringify({ orderNo: data.orderNo, tier: data.tier, violation, code: data.code }, null, 2),
      rowCount: 1,
    };
  }
}
