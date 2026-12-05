import { makeStyles } from '@fluentui/react-components';
import type { LocalLawStatus } from '@shared/types/entities.js';
import { AppLink } from './AppLink';
import { StatusBadge, toneForLocalLaw } from './StatusBadge';

const useStyles = makeStyles({
  row: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
  link: { textDecoration: 'none', ':hover': { textDecoration: 'none', opacity: 0.85 } },
});

export function LocalLawBadges({ laws }: { laws: LocalLawStatus[] }) {
  const s = useStyles();
  return (
    <div className={s.row}>
      {laws.map((l) => (
        <AppLink key={l.law} to={`/issue/local-law/${l.law}`} className={s.link} aria-label={`${l.label} — open guide`}>
          <StatusBadge tone={toneForLocalLaw(l.state)} size="large">
            {l.label}
          </StatusBadge>
        </AppLink>
      ))}
    </div>
  );
}
