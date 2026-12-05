import {
  Caption1,
  makeStyles,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  tokens,
} from '@fluentui/react-components';
import { LockClosedRegular } from '@fluentui/react-icons';
import type { TeaserEvent } from '@shared/types/entities.js';
import { formatUsd } from '../lib/format';
import { StatusBadge, toneForStatus } from './StatusBadge';

const useStyles = makeStyles({
  wrap: {
    overflowX: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: 'var(--ps-elev-1)',
  },
  table: { minWidth: '640px' },
  head: { backgroundColor: tokens.colorNeutralBackground2, fontWeight: 600 },
  masked: {
    fontFamily: tokens.fontFamilyMonospace,
    color: tokens.colorNeutralForeground3,
    letterSpacing: '0.02em',
  },
  num: { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  footer: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '10px 12px',
    color: tokens.colorNeutralForeground3,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
});

interface Props {
  events: TeaserEvent[];
  showDossierNote?: boolean;
}

/** Masked "last N events" teaser; full rows, names and record numbers are reserved for the paid dossier. */
export function TeaserLog({ events, showDossierNote }: Props) {
  const s = useStyles();
  return (
    <div className={s.wrap}>
      <Table size="small" className={s.table} aria-label="Recent public records (masked preview)">
        <TableHeader>
          <TableRow>
            {['Date', 'Source', 'Record', 'Description', 'Status', 'Amount'].map((h) => (
              <TableHeaderCell key={h} className={s.head}>
                {h}
              </TableHeaderCell>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((e) => (
            <TableRow key={`${e.date}-${e.record}`}>
              <TableCell className={s.num}>{e.date}</TableCell>
              <TableCell>{e.source}</TableCell>
              <TableCell className={s.masked}>{e.record}</TableCell>
              <TableCell>{e.description}</TableCell>
              <TableCell>
                <StatusBadge tone={toneForStatus(e.status)}>{e.status}</StatusBadge>
              </TableCell>
              <TableCell className={s.num}>{e.amountUsd === null ? '—' : formatUsd(e.amountUsd)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {showDossierNote && (
        <Caption1 className={s.footer}>
          <LockClosedRegular aria-hidden="true" />
          Full record history in the dossier · record numbers and names unmasked after purchase
        </Caption1>
      )}
    </div>
  );
}
