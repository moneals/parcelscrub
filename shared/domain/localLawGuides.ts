/** Static Local Law guide content served at /issue/local-law/{law} and GET /api/codes/{law}. */
import type { LocalLawGuide } from '../types/api.js';
import type { LocalLaw } from '../types/entities.js';
import { FISP_CYCLE_10 } from './localLaw.js';

export const LOCAL_LAW_GUIDES: Record<LocalLaw, LocalLawGuide> = {
  ll11: {
    law: 'll11',
    shortName: 'LL11 / FISP',
    title: 'Local Law 11 — Facade Inspection & Safety Program (FISP)',
    summary:
      'Buildings taller than six stories must have exterior walls and appurtenances inspected by a Qualified Exterior Wall Inspector (QEWI) every five years and file a technical report with DOB.',
    cycles: FISP_CYCLE_10.map((c) => ({
      subCycle: c.subCycle,
      appliesTo: `Block ending ${c.blockEndings.join(', ')}`,
      window: `${c.windowStart} → ${c.windowEnd}`,
    })),
    statuses: [
      { label: 'SAFE', meaning: 'No unsafe conditions or repairs required during the cycle.' },
      { label: 'SWARMP', meaning: 'Safe with a repair and maintenance program — repair within 5 years.' },
      { label: 'UNSAFE', meaning: 'Unsafe condition — repair now and install a sidewalk shed immediately.' },
    ],
    checklist: [
      'Confirm sub-cycle from the last digit of the tax block',
      'Hire a QEWI and schedule a close-up inspection',
      'File the technical report in DOB NOW: Safety before the window closes',
      'Correct UNSAFE conditions and file an amended report',
      'Keep sidewalk shed permits current until repairs are complete',
    ],
    penalties: 'Late filing $1,000/month; failure to correct UNSAFE conditions $1,000/month plus civil penalties.',
  },
  ll126: {
    law: 'll126',
    shortName: 'LL126',
    title: 'Local Law 126 — Periodic Inspection of Parking Structures',
    summary:
      'Parking structures must be inspected by a Qualified Parking Structure Inspector (QPSI) every six years, with annual observations by the owner.',
    cycles: [
      { subCycle: 'Sub-cycle A', appliesTo: 'Manhattan CD 1–7', window: '2022-01-01 → 2023-12-31' },
      { subCycle: 'Sub-cycle B', appliesTo: 'Manhattan CD 8–12', window: '2024-01-01 → 2025-12-31' },
      { subCycle: 'Sub-cycle C', appliesTo: 'All other boroughs', window: '2026-01-01 → 2027-12-31' },
    ],
    statuses: [
      { label: 'SAFE', meaning: 'No unsafe conditions found.' },
      { label: 'SREM', meaning: 'Safe with repair/engineering monitoring.' },
      { label: 'UNSAFE', meaning: 'Unsafe — immediate protection and repair required.' },
    ],
    checklist: ['Confirm the structure is covered', 'Engage a QPSI', 'File the assessment report', 'Complete repairs'],
    penalties: 'Failure to file: $5,000; failure to correct unsafe conditions: $1,000/month.',
  },
  ll152: {
    law: 'll152',
    shortName: 'LL152',
    title: 'Local Law 152 — Periodic Gas Piping Inspections',
    summary:
      'Gas piping in most buildings (all except 1–2 family / R-3 homes) must be inspected by a Licensed Master Plumber every four years; the due year depends on the community district.',
    cycles: [
      { subCycle: 'A — 2024, 2028', appliesTo: 'CD 1, 3, 10', window: 'Jan 1 – Dec 31' },
      { subCycle: 'B — 2025, 2029', appliesTo: 'CD 2, 5, 7, 13, 18', window: 'Jan 1 – Dec 31' },
      { subCycle: 'C — 2026, 2030', appliesTo: 'CD 4, 6, 8, 9, 16', window: 'Jan 1 – Dec 31' },
      { subCycle: 'D — 2027, 2031', appliesTo: 'CD 11, 12, 14, 15, 17', window: 'Jan 1 – Dec 31' },
    ],
    statuses: [
      { label: 'GPS1', meaning: 'Inspection report given to the owner (within 30 days of the inspection).' },
      { label: 'GPS2', meaning: 'Certification filed with DOB (within 60 days of the inspection).' },
    ],
    checklist: [
      'Confirm your community district and sub-cycle year',
      'Hire a Licensed Master Plumber to inspect exposed gas piping',
      'Correct any conditions found and keep the inspection report',
      'File the certification with DOB (DOB NOW: Safety) within 60 days — a one-time 180-day extension can be requested',
    ],
    penalties: 'Failure to file the inspection certification: up to $5,000.',
  },
  ll97: {
    law: 'll97',
    shortName: 'LL97',
    title: 'Local Law 97 — Building Emissions Limits',
    summary:
      'Buildings over 25,000 sq ft must meet annual greenhouse-gas emissions limits, with stricter limits from 2030. Excess emissions are fined per metric ton of CO2e.',
    cycles: [
      { subCycle: '2024–2029', appliesTo: 'Covered buildings', window: 'Annual report by May 1' },
      { subCycle: '2030–2034', appliesTo: 'Covered buildings', window: 'Stricter limits' },
    ],
    statuses: [
      { label: 'Within limits', meaning: 'Reported emissions at or below the limit.' },
      { label: 'Over limit', meaning: 'Penalty of $268 per tCO2e above the limit.' },
    ],
    checklist: [
      'Check the DOB Covered Buildings List',
      'Benchmark energy use (LL84)',
      'File the annual emissions report',
      'Plan retrofits before 2030 limits apply',
    ],
    penalties: '$268 per metric ton CO2e over the limit; failure to report $0.50/sq ft/month.',
  },
};
