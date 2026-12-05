import type {
  BinSummary,
  Building,
  Certificate,
  Complaint,
  DossierTier,
  LlFiling,
  PermitJob,
  Violation,
  ViolationCode,
} from '../../../../shared/types/entities.js';

export interface BuildingDossierData {
  orderNo: string;
  generatedAt: string;
  building: Building;
  summary: BinSummary;
  violations: Violation[];
  permits: PermitJob[];
  complaints: Complaint[];
  certificates: Certificate[];
  filings: LlFiling[];
}

export interface ViolationDossierData {
  orderNo: string;
  generatedAt: string;
  tier: DossierTier;
  building: Building;
  summary: BinSummary | null;
  violation: Violation;
  code: ViolationCode | null;
}

export interface RenderedReport {
  pdf: Buffer;
  csv: string;
  json: string;
  pageCount?: number;
  rowCount: number;
}

/** Renders paid dossiers (PDF via lazily-imported @react-pdf/renderer, plus CSV/JSON). */
export interface IReportRenderer {
  renderBuilding(data: BuildingDossierData): Promise<RenderedReport>;
  renderViolation(data: ViolationDossierData): Promise<RenderedReport>;
}
