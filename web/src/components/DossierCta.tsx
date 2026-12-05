import { useState } from 'react';
import {
  Button,
  Caption1,
  Card,
  CardHeader,
  Checkbox,
  makeStyles,
  MessageBar,
  MessageBarBody,
  Spinner,
  Subtitle2,
  tokens,
} from '@fluentui/react-components';
import { CheckmarkRegular, DocumentPdfRegular } from '@fluentui/react-icons';
import { BUILDING_DOSSIER_PRICE_USD, WATCHDOG_BUMP_TRIAL_DAYS, WATCHDOG_PLANS } from '@shared/domain/pricing.js';
import { useCheckout } from '../hooks/useCheckout';

const useStyles = makeStyles({
  card: { padding: '16px', gap: '12px', boxShadow: 'var(--ps-elev-2)' },
  price: { fontSize: '28px', fontWeight: 700, letterSpacing: '-0.02em', color: tokens.colorNeutralForeground1 },
  list: { margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '4px' },
  li: { display: 'flex', gap: '6px', alignItems: 'flex-start', color: tokens.colorNeutralForeground2, '& svg': { color: tokens.colorPaletteGreenForeground1, marginTop: '3px', flexShrink: 0 } },
  bump: {
    border: `1px dashed var(--ps-accent)`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: 'var(--ps-accent-soft)',
    padding: '4px 6px',
  },
  cta: { width: '100%' },
  muted: { color: tokens.colorNeutralForeground3 },
});

interface Props {
  bin: string;
}

export function DossierCta({ bin }: Props) {
  const s = useStyles();
  const [bump, setBump] = useState(true);
  const { start, pendingKey, error } = useCheckout();
  const single = WATCHDOG_PLANS.single;

  return (
    <Card className={s.card}>
      <CardHeader
        image={<DocumentPdfRegular fontSize={28} color="var(--ps-primary)" aria-hidden="true" />}
        header={<Subtitle2>Building Dossier</Subtitle2>}
        description={<Caption1 className={s.muted}>PDF + CSV + JSON · delivered in under a minute</Caption1>}
      />
      <span className={s.price}>${BUILDING_DOSSIER_PRICE_USD}</span>
      <ul className={s.list}>
        {['Every public record unmasked', 'Owner & respondent names', 'Lien, SWO and vacate cross-check', 'Local Law deadlines & penalty exposure'].map(
          (t) => (
            <li key={t} className={s.li}>
              <CheckmarkRegular aria-hidden="true" />
              <Caption1>{t}</Caption1>
            </li>
          ),
        )}
      </ul>
      <div className={s.bump}>
        <Checkbox
          checked={bump}
          onChange={(_, d) => setBump(d.checked === true)}
          label={`Add Watchdog Single — first ${WATCHDOG_BUMP_TRIAL_DAYS} days free, then $${single.priceUsd}/mo`}
        />
      </div>
      <Button
        appearance="primary"
        size="large"
        className={s.cta}
        icon={pendingKey ? <Spinner size="tiny" /> : <DocumentPdfRegular />}
        disabled={pendingKey !== null}
        onClick={() => void start({ kind: 'building', bin, watchdogBump: bump })}
      >
        {pendingKey ? 'Opening secure checkout…' : `Get the $${BUILDING_DOSSIER_PRICE_USD} Dossier`}
      </Button>
      {error && (
        <MessageBar intent="error">
          <MessageBarBody>Checkout couldn't start: {error.message}</MessageBarBody>
        </MessageBar>
      )}
      <Caption1 className={s.muted}>Secure checkout by Stripe · sales tax calculated at checkout</Caption1>
    </Card>
  );
}
