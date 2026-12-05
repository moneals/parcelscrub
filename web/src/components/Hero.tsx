import type { ReactNode } from 'react';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  hero: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: tokens.borderRadiusMedium,
    padding: '36px 32px 32px',
    color: '#FFFFFF',
    backgroundImage: 'linear-gradient(135deg, var(--ps-primary-strong) 0%, #1B365D 48%, #8C6A2A 82%, var(--ps-accent) 100%)',
    boxShadow: 'var(--ps-elev-2)',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    '@media (max-width: 640px)': { padding: '24px 18px' },
  },
  mesh: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    opacity: 0.7,
  },
  photo: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    opacity: 0.16,
    mixBlendMode: 'luminosity',
    pointerEvents: 'none',
  },
  content: {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  eyebrow: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    textTransform: 'uppercase',
    letterSpacing: '0.12em',
    fontSize: '11px',
    fontWeight: 600,
    color: 'rgba(255,255,255,0.88)',
    '::before': {
      content: '""',
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      backgroundColor: 'var(--ps-accent)',
      boxShadow: '0 0 0 3px rgba(224,159,31,0.25)',
    },
  },
  title: {
    margin: 0,
    fontSize: 'clamp(26px, 3.4vw, 38px)',
    lineHeight: 1.1,
    letterSpacing: '-0.02em',
    fontWeight: 700,
    maxWidth: '24ch',
  },
  titleWide: { maxWidth: '34ch' },
  subtitle: {
    margin: 0,
    fontSize: '15px',
    lineHeight: 1.55,
    maxWidth: '62ch',
    opacity: 0.9,
  },
  actions: { display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginTop: '4px' },
});

interface HeroProps {
  eyebrow: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  top?: ReactNode;
  imageUrl?: string;
  wide?: boolean;
}

/** Brand-gradient hero with eyebrow, headline, subtitle, CTAs and ambient SVG mesh. */
export function Hero({ eyebrow, title, subtitle, actions, children, top, imageUrl, wide }: HeroProps) {
  const s = useStyles();
  return (
    <section className={s.hero}>
      {imageUrl && <img className={s.photo} src={imageUrl} alt="" aria-hidden="true" loading="eager" />}
      <svg className={s.mesh} aria-hidden="true" viewBox="0 0 800 400" preserveAspectRatio="none">
        <defs>
          <radialGradient id="ps-mesh-1" cx="0%" cy="0%" r="80%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="ps-mesh-2" cx="100%" cy="100%" r="80%">
            <stop offset="0%" stopColor="var(--ps-accent)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--ps-accent)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="800" height="400" fill="url(#ps-mesh-1)" />
        <rect width="800" height="400" fill="url(#ps-mesh-2)" />
      </svg>
      <div className={s.content}>
        {top}
        <span className={s.eyebrow}>{eyebrow}</span>
        <h1 className={mergeClasses(s.title, wide && s.titleWide)}>{title}</h1>
        {subtitle && <p className={s.subtitle}>{subtitle}</p>}
        {children}
        {actions && <div className={s.actions}>{actions}</div>}
      </div>
    </section>
  );
}
