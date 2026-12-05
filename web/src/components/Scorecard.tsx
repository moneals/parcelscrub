import type { ReactElement } from 'react';
import { Caption1, Card, makeStyles, tokens } from '@fluentui/react-components';
import {
  DocumentBulletListRegular,
  GavelRegular,
  HomePersonRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import type { ScorecardView } from '@shared/types/api.js';
import { formatUsd } from '../lib/format';

const useStyles = makeStyles({
  row: { display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' },
  tile: {
    padding: '14px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    boxShadow: 'var(--ps-elev-1)',
    transitionProperty: 'transform, box-shadow',
    transitionDuration: '180ms',
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    ':hover': { transform: 'translateY(-2px)', boxShadow: 'var(--ps-elev-2)' },
    '@media (prefers-reduced-motion: reduce)': { transitionDuration: '0ms', ':hover': { transform: 'none' } },
  },
  label: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    color: tokens.colorNeutralForeground3,
    '& svg': { fontSize: '16px', color: 'var(--ps-primary)' },
  },
  value: {
    fontSize: '30px',
    lineHeight: 1,
    fontWeight: 700,
    letterSpacing: '-0.02em',
    color: tokens.colorNeutralForeground1,
    fontVariantNumeric: 'tabular-nums',
  },
  delta: { color: tokens.colorPaletteRedForeground1, fontWeight: 600 },
  quiet: { color: tokens.colorNeutralForeground3 },
});

interface Tile {
  icon: ReactElement;
  label: string;
  value: number;
  delta?: string;
}

export function Scorecard({ scorecard }: { scorecard: ScorecardView }) {
  const s = useStyles();
  const tiles: Tile[] = [
    { icon: <WarningRegular />, label: 'Open DOB violations', value: scorecard.dobOpen },
    {
      icon: <GavelRegular />,
      label: 'Unresolved OATH/ECB',
      value: scorecard.ecbUnresolved,
      delta: scorecard.ecbUnpaidUsd > 0 ? `${formatUsd(scorecard.ecbUnpaidUsd)} unpaid` : undefined,
    },
    { icon: <DocumentBulletListRegular />, label: 'Open permits', value: scorecard.permitsOpen },
    {
      icon: <HomePersonRegular />,
      label: 'HPD open violations',
      value: scorecard.hpdOpen,
      delta: scorecard.hpdClassC > 0 ? `Class C ${scorecard.hpdClassC}` : undefined,
    },
  ];
  return (
    <div className={s.row} role="list" aria-label="Risk scorecard">
      {tiles.map((t) => (
        <Card key={t.label} className={s.tile} role="listitem" appearance="outline">
          <span className={s.label}>
            {t.icon}
            {t.label}
          </span>
          <span className={s.value}>{t.value}</span>
          {t.delta ? <Caption1 className={s.delta}>{t.delta}</Caption1> : <Caption1 className={s.quiet}>&nbsp;</Caption1>}
        </Card>
      ))}
    </div>
  );
}
