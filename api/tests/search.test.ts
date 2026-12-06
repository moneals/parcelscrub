import { describe, expect, it } from 'vitest';
import { normalizeAddress, normalizeSearchQuery } from '../../shared/domain/slug.js';
import { violationNumberCandidates } from '../src/services/readModel.js';

describe('violation number search', () => {
  it('also tries the unpadded DOB form of a zero-padded OATH ticket', () => {
    expect(violationNumberCandidates('034044233r')).toEqual(['034044233R', '34044233R']);
    expect(violationNumberCandidates('34044233R')).toEqual(['34044233R']);
  });
});

describe('address search normalization', () => {
  it('matches spelled-out and numbered ordinals the way city data stores them', () => {
    expect(normalizeAddress('338 Fifth Avenue')).toBe('338 5 AVE');
    expect(normalizeAddress('338 5th Ave')).toBe('338 5 AVE');
  });

  it('drops borough, city, state and ZIP typed after the street', () => {
    expect(normalizeSearchQuery('350 5th Ave, Manhattan')).toBe('350 5 AVE');
    expect(normalizeSearchQuery('338 5 AVENUE MANHATTAN')).toBe('338 5 AVE');
    expect(normalizeSearchQuery('338 Fifth Avenue New York NY 10001')).toBe('338 5 AVE');
    expect(normalizeSearchQuery('10 Richmond Terrace Staten Island')).toBe('10 RICHMOND TER');
  });

  it('keeps streets named after a locality', () => {
    expect(normalizeSearchQuery('1 New York Ave, Brooklyn')).toBe('1 NEW YORK AVE');
    expect(normalizeSearchQuery('1 New York Ave Brooklyn')).toBe('1 NEW YORK AVE');
    expect(normalizeSearchQuery('100 New York')).toBe('100 NEW YORK');
  });
});
