/**
 * Local Law compliance rules (pure, unit-testable).
 * - LL11 / FISP: cycle 10 sub-cycles by last digit of tax block; applies to buildings > 6 stories.
 * - LL126: parking structures — status only from filings (no filing → not applicable).
 * - LL152: gas piping — due year from community district schedule (not on Open Data; plan R7).
 * - LL97: covered-buildings list + LL84 emissions → estimated penalty.
 */
import type { LlFiling, LocalLaw, LocalLawState, LocalLawStatus } from '../types/entities.js';

export interface FispSubCycle {
  subCycle: '10A' | '10B' | '10C';
  blockEndings: number[];
  windowStart: string;
  windowEnd: string;
}

export const FISP_CYCLE_10: FispSubCycle[] = [
  { subCycle: '10A', blockEndings: [4, 5, 6, 9], windowStart: '2025-02-21', windowEnd: '2027-02-21' },
  { subCycle: '10B', blockEndings: [1, 2, 3], windowStart: '2026-02-21', windowEnd: '2028-02-21' },
  { subCycle: '10C', blockEndings: [0, 7, 8], windowStart: '2027-02-21', windowEnd: '2029-02-21' },
];

export function fispSubCycleForBlock(block: string): FispSubCycle {
  const last = Number(block.trim().slice(-1));
  return FISP_CYCLE_10.find((c) => c.blockEndings.includes(last)) ?? FISP_CYCLE_10[0];
}

/**
 * LL152 gas piping: inspections every 4 years by community-district sub-cycle (DOB "Gas Piping Inspections" page):
 * A = CD 1, 3, 10 (2024, 2028, …) · B = CD 2, 5, 7, 13, 18 (2025, 2029) · C = CD 4, 6, 8, 9, 16 (2026, 2030) ·
 * D = CD 11, 12, 14, 15, 17 (2027, 2031). Filing deadline Dec 31 of the sub-cycle year.
 */
export const LL152_FIRST_YEAR_BY_CD: Record<number, number> = {
  1: 2024, 3: 2024, 10: 2024,
  2: 2025, 5: 2025, 7: 2025, 13: 2025, 18: 2025,
  4: 2026, 6: 2026, 8: 2026, 9: 2026, 16: 2026,
  11: 2027, 12: 2027, 14: 2027, 15: 2027, 17: 2027,
};
const LL152_SUBCYCLE: Record<number, string> = { 2024: 'A', 2025: 'B', 2026: 'C', 2027: 'D' };

/** DOF building classes exempt from LL152 (R-3 / 1–2 family and similar), per DOB. */
const LL152_EXEMPT_CLASS = /^(A|B[1239]|CM|N2|S[012]|V)/;
export const isLl152Exempt = (bldgClass?: string) => LL152_EXEMPT_CLASS.test(bldgClass ?? '');

/**
 * Next LL152 deadline on or after `today` (rolls forward every 4 years). We hold no LL152 filing data, so a past
 * deadline means "next cycle", never "overdue". PLUTO `cd` is borough digit + 2-digit district (e.g. `308`).
 */
export function ll152NextDue(cd: string | undefined, today: Date = new Date()): { dueDate: string; subCycle: string } | undefined {
  if (!cd || !/^\d{3}$/.test(cd)) return undefined;
  const first = LL152_FIRST_YEAR_BY_CD[Number(cd.slice(1))];
  if (!first) return undefined;
  const year = today.getUTCFullYear();
  const due = first + Math.max(0, Math.ceil((year - first) / 4)) * 4;
  return { dueDate: `${due}-12-31`, subCycle: LL152_SUBCYCLE[first] };
}

/** LL97 penalty per metric ton CO2e over the limit. */
export const LL97_PENALTY_PER_TON_USD = 268;

export interface LocalLawInput {
  block: string;
  floors?: number;
  bldgClass?: string;
  cd?: string;
  filings: LlFiling[];
  ll97Covered: boolean;
  /** CBL compliance pathway 0–4 (see LL97_PATHWAY_LABEL). */
  ll97Pathway?: number;
  /** Estimated annual tCO2e over the current (2024–2029) limit, from the latest LL84 filing. */
  ll97ExcessTons?: number;
  today?: Date;
}

/** DOB Covered Buildings List compliance pathways. */
export const LL97_PATHWAY_LABEL: Record<number, string> = {
  0: 'Article 320 limits since 2024',
  1: 'rent-regulated — Article 320 limits from 2026',
  2: 'income-restricted — limits from 2035',
  3: 'Article 321 — prescriptive energy measures',
  4: 'city-owned / NYCHA pathway',
};

const DAY = 86_400_000;

function dueState(dueDate: string | undefined, today: Date): LocalLawState {
  if (!dueDate) return 'unknown';
  const diff = (Date.parse(dueDate) - today.getTime()) / DAY;
  if (diff < 0) return 'overdue';
  if (diff <= 365) return 'due-soon';
  return 'ok';
}

function latest(filings: LlFiling[], law: LlFiling['law']): LlFiling | undefined {
  return filings
    .filter((f) => f.law === law)
    .sort((a, b) => (b.filedAt ?? '').localeCompare(a.filedAt ?? ''))[0];
}

export function computeLocalLaws(input: LocalLawInput): Record<LocalLaw, LocalLawStatus> {
  const today = input.today ?? new Date();

  // LL11 / FISP
  let ll11: LocalLawStatus;
  if ((input.floors ?? 0) <= 6) {
    ll11 = { law: 'll11', state: 'not-applicable', label: 'LL11/FISP — Not applicable (≤ 6 stories)' };
  } else {
    const sc = fispSubCycleForBlock(input.block);
    const f = latest(input.filings, 'll11');
    const status = f?.status?.toUpperCase();
    let state: LocalLawState = dueState(sc.windowEnd, today);
    if (status === 'UNSAFE') state = 'unsafe';
    else if (f && f.cycle?.startsWith('10')) state = status === 'SWARMP' ? 'due-soon' : 'ok';
    ll11 = {
      law: 'll11',
      state,
      cycle: sc.subCycle,
      status,
      filedAt: f?.filedAt,
      dueDate: sc.windowEnd,
      label: f
        ? `LL11/FISP Cycle ${sc.subCycle} — ${status ?? 'FILED'} filed ${f.filedAt ?? ''}`.trim()
        : `LL11/FISP Cycle ${sc.subCycle} — due by ${sc.windowEnd}`,
    };
  }

  // LL126 parking structures
  const p = latest(input.filings, 'll126');
  const ll126: LocalLawStatus = p
    ? {
        law: 'll126',
        state: p.status?.toUpperCase() === 'UNSAFE' ? 'unsafe' : dueState(p.dueDate, today),
        status: p.status,
        filedAt: p.filedAt,
        dueDate: p.dueDate,
        cycle: p.cycle,
        label: `LL126 — ${p.status ?? 'Filed'}${p.filedAt ? ` ${p.filedAt}` : ''}`,
      }
    : { law: 'll126', state: 'not-applicable', label: 'LL126 — Not applicable' };

  // LL152 gas piping
  const exempt = isLl152Exempt(input.bldgClass);
  const gas = exempt ? undefined : ll152NextDue(input.cd, today);
  const cdNo = input.cd ? Number(input.cd.slice(1)) : undefined;
  const ll152: LocalLawStatus = exempt
    ? { law: 'll152', state: 'not-applicable', label: 'LL152 — Exempt (1–2 family / R-3)' }
    : {
        law: 'll152',
        state: gas ? (dueState(gas.dueDate, today) === 'due-soon' ? 'due-soon' : 'ok') : 'unknown',
        dueDate: gas?.dueDate,
        cycle: gas ? `Sub-cycle ${gas.subCycle}${cdNo ? ` (CD ${cdNo})` : ''}` : undefined,
        label: gas
          ? `LL152 — Next inspection due by ${gas.dueDate} (sub-cycle ${gas.subCycle}${cdNo ? `, CD ${cdNo}` : ''})`
          : 'LL152 — Due window unknown',
      };

  // LL97 emissions
  const est = input.ll97ExcessTons && input.ll97ExcessTons > 0
    ? Math.round(input.ll97ExcessTons * LL97_PENALTY_PER_TON_USD)
    : 0;
  const pathway = input.ll97Pathway !== undefined ? LL97_PATHWAY_LABEL[input.ll97Pathway] : undefined;
  const ll97: LocalLawStatus = input.ll97Covered
    ? {
        law: 'll97',
        state: est > 0 ? 'due-soon' : 'ok',
        estPenaltyUsd: est,
        cycle: pathway,
        label:
          est > 0
            ? `LL97 — Covered, est. penalty $${est.toLocaleString('en-US')}/yr at current limits`
            : input.ll97ExcessTons === 0
              ? 'LL97 — Covered, within current limits (estimate)'
              : `LL97 — Covered${pathway ? ` (${pathway})` : ''}`,
      }
    : { law: 'll97', state: 'not-applicable', label: 'LL97 — Not on the Covered Buildings List' };

  return { ll11, ll126, ll152, ll97 };
}
