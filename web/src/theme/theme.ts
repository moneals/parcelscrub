import {
  createDarkTheme,
  createLightTheme,
  type BrandVariants,
  type Theme,
} from '@fluentui/react-components';

/** Plan Section 7 palette. */
export const palette = {
  primary: '#1B365D',
  accent: '#E09F1F',
  surface: '#F5F6F8',
  text: '#14202E',
  muted: '#5E6B7A',
  border: '#D9DEE5',
} as const;

export const fontFamily = 'Inter, "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif';

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(hex: string, target: string, amount: number): string {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  const out = a.map((c, i) => Math.round(c + (b[i] - c) * amount));
  return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** 16-step ramp around `primary` (brand[80] === primary), darker below and lighter above. */
function buildBrandRamp(primary: string): BrandVariants {
  const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160] as const;
  const ramp: Record<number, string> = {};
  for (const step of steps) {
    if (step < 80) ramp[step] = mix(primary, '#000000', ((80 - step) / 70) * 0.82);
    else if (step === 80) ramp[step] = primary;
    else ramp[step] = mix(primary, '#ffffff', ((step - 80) / 80) * 0.94);
  }
  return ramp as BrandVariants;
}

export const brandRamp = buildBrandRamp(palette.primary);

const shared: Partial<Theme> = {
  fontFamilyBase: fontFamily,
  borderRadiusSmall: '4px',
  borderRadiusMedium: '6px',
  borderRadiusLarge: '6px',
  borderRadiusXLarge: '10px',
};

export const lightTheme: Theme = {
  ...createLightTheme(brandRamp),
  ...shared,
  colorNeutralForeground1: palette.text,
  colorNeutralForeground2: '#2A3746',
  colorNeutralForeground3: palette.muted,
  colorNeutralStroke1: palette.border,
  colorNeutralStroke2: '#E4E8ED',
  colorNeutralBackground2: palette.surface,
  colorNeutralBackground3: '#EDEFF3',
};

const darkBase = createDarkTheme(brandRamp);
export const darkTheme: Theme = {
  ...darkBase,
  ...shared,
  colorBrandForeground1: brandRamp[130],
  colorBrandBackground: brandRamp[100],
  colorBrandBackgroundHover: brandRamp[110],
  colorBrandBackgroundPressed: brandRamp[90],
  colorBrandBackgroundSelected: brandRamp[100],
  colorCompoundBrandStroke: brandRamp[120],
  colorCompoundBrandBackground: brandRamp[120],
  colorBrandForegroundLink: brandRamp[140],
  colorBrandForegroundLinkHover: brandRamp[150],
  colorNeutralBackground1: '#162231',
  colorNeutralBackground2: '#0F1824',
  colorNeutralBackground3: '#1C2A3B',
  colorNeutralForeground3: '#9AA7B6',
  colorNeutralStroke1: '#2C3B4E',
  colorNeutralStroke2: '#243245',
};

export type ThemeMode = 'light' | 'dark';

/** Brand CSS custom properties consumed by makeStyles (accent and chrome are not Fluent tokens). */
export function brandCssVars(mode: ThemeMode): Record<string, string> {
  return mode === 'light'
    ? {
        '--ps-primary': palette.primary,
        '--ps-primary-strong': brandRamp[60],
        '--ps-accent': palette.accent,
        '--ps-accent-soft': '#FDF3E1',
        '--ps-accent-ink': '#7A5208',
        '--ps-chrome': palette.primary,
        '--ps-chrome-ink': '#FFFFFF',
        '--ps-chrome-muted': '#B9C6D8',
        '--ps-elev-1': '0 1px 2px rgba(20, 32, 46, 0.06)',
        '--ps-elev-2': '0 4px 12px rgba(20, 32, 46, 0.10)',
        '--ps-elev-3': '0 12px 28px rgba(20, 32, 46, 0.16)',
      }
    : {
        '--ps-primary': brandRamp[130],
        '--ps-primary-strong': brandRamp[80],
        '--ps-accent': palette.accent,
        '--ps-accent-soft': '#3A2C12',
        '--ps-accent-ink': '#F5C66A',
        '--ps-chrome': '#0B1626',
        '--ps-chrome-ink': '#FFFFFF',
        '--ps-chrome-muted': '#9AA7B6',
        '--ps-elev-1': '0 1px 2px rgba(0, 0, 0, 0.4)',
        '--ps-elev-2': '0 4px 12px rgba(0, 0, 0, 0.45)',
        '--ps-elev-3': '0 12px 28px rgba(0, 0, 0, 0.55)',
      };
}
