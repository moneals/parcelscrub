import { useState } from 'react';
import {
  Button,
  Caption1,
  Card,
  CardHeader,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarBody,
  Radio,
  RadioGroup,
  Spinner,
  Subtitle1,
  tokens,
} from '@fluentui/react-components';
import { DocumentPdfRegular, SearchRegular } from '@fluentui/react-icons';
import type { DossierTierOffer } from '@shared/types/api.js';
import type { DossierTier } from '@shared/types/entities.js';
import { useCheckout } from '../hooks/useCheckout';
import { useRouterLink } from './AppLink';
import { StatusBadge } from './StatusBadge';

const useStyles = makeStyles({
  card: { padding: '16px', gap: '12px', boxShadow: 'var(--ps-elev-2)' },
  tiers: { display: 'grid', gap: '8px' },
  tier: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '4px',
    padding: '8px 10px 8px 2px',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    transitionProperty: 'border-color, box-shadow',
    transitionDuration: '150ms',
  },
  tierSelected: { border: `2px solid ${tokens.colorBrandStroke1}`, boxShadow: 'var(--ps-elev-1)' },
  tierBody: { display: 'flex', flexDirection: 'column', gap: '2px', paddingTop: '6px', flex: 1 },
  tierHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontWeight: 600 },
  muted: { color: tokens.colorNeutralForeground3 },
  cta: { width: '100%' },
});

interface Props {
  tiers: DossierTierOffer[];
  /** When omitted (code explainer pages) the card links to search instead of checkout. */
  violationId?: string;
  recordLabel: string;
}

export function ViolationDossierCard({ tiers, violationId, recordLabel }: Props) {
  const s = useStyles();
  const recommended = tiers.find((t) => t.recommended)?.tier ?? tiers[tiers.length - 1]?.tier ?? 39;
  const [selected, setSelected] = useState<DossierTier>(recommended);
  const { start, pendingKey, error } = useCheckout();
  const searchLink = useRouterLink('/');
  const chosen = tiers.find((t) => t.tier === selected);

  return (
    <Card className={s.card}>
      <CardHeader
        image={<DocumentPdfRegular fontSize={28} color="var(--ps-primary)" aria-hidden="true" />}
        header={<Subtitle1 as="h2">Violation Resolution Dossier</Subtitle1>}
        description={<Caption1 className={s.muted}>PDF · instant</Caption1>}
      />
      <Caption1>Everything needed to cure, contest, or price {recordLabel} into a deal.</Caption1>
      <RadioGroup
        className={s.tiers}
        value={String(selected)}
        onChange={(_, d) => setSelected(Number(d.value) as DossierTier)}
        aria-label="Dossier tier"
      >
        {tiers.map((t) => (
          <div key={t.tier} className={mergeClasses(s.tier, t.tier === selected && s.tierSelected)}>
            <Radio value={String(t.tier)} aria-label={`$${t.tier} ${t.name}`} />
            <div className={s.tierBody}>
              <span className={s.tierHead}>
                ${t.priceUsd} {t.name}
                {t.recommended && <StatusBadge tone="brand">Recommended</StatusBadge>}
              </span>
              <Caption1 className={s.muted}>{t.includes.join(' · ')}</Caption1>
            </div>
          </div>
        ))}
      </RadioGroup>
      {violationId ? (
        <Button
          appearance="primary"
          size="large"
          className={s.cta}
          icon={pendingKey ? <Spinner size="tiny" /> : <DocumentPdfRegular />}
          disabled={pendingKey !== null}
          onClick={() => void start({ kind: 'violation', violationId, tier: selected })}
        >
          {pendingKey ? 'Opening secure checkout…' : `Get the $${chosen?.priceUsd ?? selected} Resolution Dossier`}
        </Button>
      ) : (
        <Button appearance="primary" size="large" className={s.cta} icon={<SearchRegular />} as="a" {...searchLink}>
          Find your violation number
        </Button>
      )}
      {error && (
        <MessageBar intent="error">
          <MessageBarBody>Checkout couldn't start: {error.message}</MessageBarBody>
        </MessageBar>
      )}
    </Card>
  );
}
