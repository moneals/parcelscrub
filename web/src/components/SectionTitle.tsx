import type { ReactElement, ReactNode } from 'react';
import { Caption1, makeStyles, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: '12px',
    flexWrap: 'wrap',
    marginTop: '4px',
  },
  h: {
    margin: 0,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '16px',
    fontWeight: 600,
    color: tokens.colorNeutralForeground1,
    '& svg': { color: 'var(--ps-primary)', fontSize: '20px' },
  },
  hint: { color: tokens.colorNeutralForeground3 },
});

export function SectionTitle({ icon, title, hint, id }: { icon: ReactElement; title: string; hint?: ReactNode; id?: string }) {
  const s = useStyles();
  return (
    <div className={s.row} id={id}>
      <h2 className={s.h}>
        {icon}
        {title}
      </h2>
      {hint && <Caption1 className={s.hint}>{hint}</Caption1>}
    </div>
  );
}
