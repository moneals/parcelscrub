import { Body1Strong, Caption1, Card, makeStyles, tokens } from '@fluentui/react-components';
import { ShieldErrorRegular } from '@fluentui/react-icons';
import type { BuildingSummaryView } from '@shared/types/api.js';
import { StatusBadge, toneForLevel } from './StatusBadge';

const useStyles = makeStyles({
  card: {
    padding: '16px',
    gap: '10px',
    borderLeft: '4px solid var(--ps-accent)',
    backgroundColor: 'var(--ps-accent-soft)',
    boxShadow: 'var(--ps-elev-1)',
  },
  severe: { borderLeftColor: tokens.colorPaletteRedBorder2 },
  head: { display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--ps-accent-ink)', '& svg': { fontSize: '20px' } },
  headline: { fontSize: '15px', lineHeight: 1.4, color: tokens.colorNeutralForeground1 },
  reasons: { margin: 0, paddingLeft: '18px', color: tokens.colorNeutralForeground2, display: 'grid', gap: '2px' },
});

export function TitleAlert({ alert }: { alert: BuildingSummaryView['titleAlert'] }) {
  const s = useStyles();
  if (alert.level === 'none') return null;
  return (
    <Card className={s.card} appearance="filled-alternative" role="note" aria-label="Title alert">
      <div className={s.head}>
        <ShieldErrorRegular aria-hidden="true" />
        <StatusBadge tone={toneForLevel(alert.level)}>Title Alert · {alert.level}</StatusBadge>
      </div>
      <Body1Strong className={s.headline}>{alert.headline}</Body1Strong>
      {alert.reasons.length > 0 && (
        <Caption1 as="span">
          <ul className={s.reasons}>
            {alert.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Caption1>
      )}
    </Card>
  );
}
