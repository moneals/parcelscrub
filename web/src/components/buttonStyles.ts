import { makeStyles, tokens } from '@fluentui/react-components';

/** Amber CTA used on top of the navy hero gradient where a navy primary button would disappear. */
export const useHeroButtonStyles = makeStyles({
  accent: {
    backgroundColor: 'var(--ps-accent)',
    color: '#14202E',
    border: '1px solid transparent',
    fontWeight: 600,
    ':hover': { backgroundColor: '#F0B033', color: '#14202E' },
    ':hover:active': { backgroundColor: '#C98A12', color: '#14202E' },
  },
  ghost: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    color: '#FFFFFF',
    border: '1px solid rgba(255,255,255,0.45)',
    ':hover': { backgroundColor: 'rgba(255,255,255,0.16)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.7)' },
    ':hover:active': { backgroundColor: 'rgba(255,255,255,0.22)', color: '#FFFFFF' },
  },
});

/** Hover lift shared by interactive cards (respects reduced motion). */
export const useLiftStyles = makeStyles({
  lift: {
    boxShadow: 'var(--ps-elev-1)',
    transitionProperty: 'transform, box-shadow, border-color',
    transitionDuration: '180ms',
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    ':hover': { transform: 'translateY(-2px)', boxShadow: 'var(--ps-elev-2)' },
    '@media (prefers-reduced-motion: reduce)': { transitionDuration: '0ms', ':hover': { transform: 'none' } },
  },
  selected: {
    border: `2px solid ${tokens.colorBrandStroke1}`,
    boxShadow: 'var(--ps-elev-2)',
  },
});
