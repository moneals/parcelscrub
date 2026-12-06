import { useState, type ReactNode } from 'react';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { BuildingMultipleRegular } from '@fluentui/react-icons';
import { buildingPhotoUrl } from '../lib/buildingPhoto';

const useStyles = makeStyles({
  frame: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground3,
    aspectRatio: '16 / 10',
    width: '100%',
  },
  img: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  fallback: {
    position: 'absolute',
    inset: 0,
    display: 'grid',
    placeItems: 'center',
    color: tokens.colorNeutralForeground3,
    fontSize: '56px',
    backgroundImage: `linear-gradient(160deg, ${tokens.colorNeutralBackground3}, ${tokens.colorNeutralBackground2})`,
  },
  caption: {
    position: 'absolute',
    left: '8px',
    bottom: '8px',
    padding: '2px 8px',
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: 'rgba(20,32,46,0.72)',
    color: '#FFFFFF',
    fontSize: '11px',
  },
  // `left` bounds the slot to the photo so a long badge truncates (see the caller) instead of overflowing the frame.
  overlay: {
    position: 'absolute',
    top: '10px',
    right: '10px',
    left: '10px',
    display: 'flex',
    justifyContent: 'flex-end',
    pointerEvents: 'none',
    '& > *': { boxShadow: 'var(--ps-elev-1)', pointerEvents: 'auto' },
  },
  action: { position: 'absolute', right: '8px', bottom: '8px' },
});

interface Props {
  bin: string;
  alt: string;
  className?: string;
  caption?: string;
  overlay?: ReactNode;
  /** Bottom-right slot (e.g. a Street View button). */
  action?: ReactNode;
}

export function BuildingPhoto({ bin, alt, className, caption, overlay, action }: Props) {
  const s = useStyles();
  const [failed, setFailed] = useState(false);
  return (
    <div className={mergeClasses(s.frame, className)}>
      {failed ? (
        <div className={s.fallback} role="img" aria-label={alt}>
          <BuildingMultipleRegular />
        </div>
      ) : (
        <img
          className={s.img}
          src={buildingPhotoUrl(bin)}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
      {caption && <span className={s.caption}>{caption}</span>}
      {overlay && <span className={s.overlay}>{overlay}</span>}
      {action && <span className={s.action}>{action}</span>}
    </div>
  );
}
