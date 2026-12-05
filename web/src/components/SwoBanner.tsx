import { makeStyles, MessageBar, MessageBarBody, MessageBarTitle } from '@fluentui/react-components';
import type { BuildingSummaryView } from '@shared/types/api.js';

const useStyles = makeStyles({
  bar: { boxShadow: 'var(--ps-elev-1)' },
  title: { textTransform: 'uppercase', letterSpacing: '0.02em' },
});

/** Red is reserved for Stop Work Orders and vacate orders. */
export function SwoBanner({ swo, vacate }: Pick<BuildingSummaryView, 'swo' | 'vacate'>) {
  const s = useStyles();
  return (
    <>
      {swo.active && (
        <MessageBar intent="error" layout="multiline" className={s.bar} role="alert">
          <MessageBarBody>
            <MessageBarTitle className={s.title}>
              {swo.scope === 'partial' ? 'Partial stop work order' : 'Stop work order'}
              {swo.since ? ` — issued ${swo.since}` : ''}
              {swo.reason ? ` (${swo.reason})` : ''}
            </MessageBarTitle>
            Active DOB order. Affected work may not resume until the SWO is rescinded.
          </MessageBarBody>
        </MessageBar>
      )}
      {vacate.active && (
        <MessageBar intent="error" layout="multiline" className={s.bar} role="alert">
          <MessageBarBody>
            <MessageBarTitle className={s.title}>
              Vacate order{vacate.since ? ` — issued ${vacate.since}` : ''}
            </MessageBarTitle>
            {vacate.source ?? 'City agency'} order is active. Occupancy is prohibited until the order is rescinded.
          </MessageBarBody>
        </MessageBar>
      )}
    </>
  );
}
