import { describe, expect, it } from 'vitest';
import { codeContent, hpdTitle } from '../src/codes/content.js';
import { dobLabel, ecbLabel } from '../src/codes/labels.js';

describe('official code labels', () => {
  it('formats ECB section/description and DOB fixed-width type labels', () => {
    expect(ecbLabel('27-987                                                                      FAILURE TO MAINTAIN ELEVATOR')).toBe(
      'Failure to maintain elevator (§ 27-987)',
    );
    expect(dobLabel('LL1081', 'LL1081-LOCAL LAW 10/81 - ELEVATOR                                      ELEVATOROPTIONAL')).toBe(
      'Local law 10/81 - elevator',
    );
  });

  it('drops the filing year from DOB NOW Safety titles so code pages do not look stale', () => {
    const c = codeContent({ source: 'dobsafety', code: 'FTC-VT-PER-CO', description: 'Failure To File 2022 Periodic Inspection Affirmation of Correction', recordCount: 1 });
    expect(c.title).toBe('Failure to file periodic inspection affirmation of correction');
  });
});

describe('hpdTitle', () => {
  it.each([
    [
      '§ 27-2005, 27-2007, 27-2041.1 HMC, §238, § 309; § 107 (2) ( C) MDL AND 28 RCNY §25-171: REPLACE OR REPAIR THE SELF-CLOSING DOORS THAT IS MISSING OR DEFECTIVE AT STREET TO VESTIBULE 1ST STORY PUBLIC HALL , 1st STORY',
      'Replace or repair the self-closing doors that is missing or defective',
    ],
    ['§ 27-2031 ADM CODE PROVIDE HOT WATER AT ALL HOT WATER FIXTURES IN THE KITCHEN LOCATED AT APT 21, 2nd STORY', 'Provide hot water at all hot water fixtures'],
    [
      '§ 27-2017.3 HMC: TRACE AND REPAIR THE SOURCE AND ABATE THE VISIBLE MOLD CONDITION... APPROX 6 SQ.FT AT CEILING IN THE BATHROOM LOCATED AT APT 21',
      'Trace and repair the source and abate the visible mold condition',
    ],
    ['HMC ADM CODE: § 27-2017.4 ABATE THE INFESTATION CONSISTING OF ROACHES IN THE ENTIRE APARTMENT LOCATED AT APT 30', 'Abate the infestation consisting of roaches'],
    [
      '§ 27-2005 HMC: PROPERLY REPAIR OR REPLACE THE BROKEN OR DEFECTIVE LOCKING DEVICE AT BUOLDING ENTRANCE DOOR AT PUBLIC HALL',
      'Properly repair or replace the broken or defective locking device',
    ],
    [
      '§ 27-2005 HMC: PROPERLY REPAIR OR REPLACE THE BROKEN OR DEFECTIVE ELECTRICAL OUTLET AT EAST WALL IN THE 1st ROOM FROM NORTH',
      'Properly repair or replace the broken or defective electrical outlet',
    ],
  ])('%s', (raw, expected) => {
    expect(hpdTitle(raw, 'fallback')).toBe(expected);
  });
});
