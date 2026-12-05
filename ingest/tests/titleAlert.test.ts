import { describe, expect, it } from 'vitest';
import { computeTitleAlert, titleAlertHeadline, type TitleAlertInput } from '../../shared/domain/titleAlert.js';

const ll = (law: 'll11' | 'll126' | 'll152' | 'll97', state = 'ok') => ({ law, state, label: law }) as TitleAlertInput['localLaw']['ll11'];
const base: TitleAlertInput = {
  dob: { open: 0 },
  ecb: { unresolved: 0, unpaidUsd: 0 },
  permits: { open: 0 },
  swo: { active: false },
  vacate: { active: false },
  hpd: { openA: 0, openB: 0, openC: 0 },
  localLaw: { ll11: ll('ll11'), ll126: ll('ll126'), ll152: ll('ll152'), ll97: ll('ll97') },
};

describe('computeTitleAlert', () => {
  it('reports nothing for a clean building', () => {
    expect(computeTitleAlert(base)).toEqual({ level: 'none', reasons: [] });
    expect(titleAlertHeadline(base)).toBe('No closing-critical items found in public records.');
  });

  it('flags open DOB violations and unsigned permits (Empire State Building profile)', () => {
    const esb = { ...base, dob: { open: 7 }, permits: { open: 470 } };
    const r = computeTitleAlert(esb);
    expect(r.level).toBe('elevated');
    expect(r.reasons).toEqual(['7 open DOB violations', '470 permits or jobs not signed off']);
    expect(titleAlertHeadline(esb)).toBe('470 open permits and 7 open DOB violations may delay closing or refinancing.');
  });

  it('counts pending OATH/ECB, overdue Local Laws and Class C HPD (1226 Sherman Ave profile)', () => {
    const r = computeTitleAlert({
      ...base,
      ecb: { unresolved: 2, unpaidUsd: 0 },
      hpd: { openA: 20, openB: 22, openC: 43 },
      permits: { open: 3 },
      localLaw: { ...base.localLaw, ll152: ll('ll152', 'overdue') },
    });
    expect(r.level).toBe('elevated');
    expect(r.reasons).toEqual([
      '2 OATH/ECB violations awaiting hearing or certification',
      '43 open HPD Class C violations (immediately hazardous)',
      '3 permits or jobs not signed off',
      'Overdue Local Law filing: LL152',
    ]);
  });

  it('treats a vacate order plus a stop work order as severe', () => {
    expect(computeTitleAlert({ ...base, vacate: { active: true, source: 'HPD' }, swo: { active: true } }).level).toBe('severe');
  });
});
