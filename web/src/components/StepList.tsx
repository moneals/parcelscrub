import { Caption1, Card, CardHeader, makeStyles, Subtitle2, tokens } from '@fluentui/react-components';
import { CheckmarkCircleRegular } from '@fluentui/react-icons';

const useStyles = makeStyles({
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '10px' },
  card: { padding: '12px 14px', boxShadow: 'var(--ps-elev-1)' },
  num: {
    width: '30px',
    height: '30px',
    borderRadius: '50%',
    display: 'grid',
    placeItems: 'center',
    fontWeight: 700,
    fontSize: '13px',
    backgroundColor: 'var(--ps-primary)',
    color: tokens.colorNeutralForegroundOnBrand,
  },
  detail: { color: tokens.colorNeutralForeground2 },
  check: { color: tokens.colorPaletteGreenForeground1, fontSize: '20px' },
});

/** Ordered remediation steps; each entry may be `"Title — detail"`. */
export function StepList({ steps, checklist }: { steps: string[]; checklist?: boolean }) {
  const s = useStyles();
  return (
    <ol className={s.list}>
      {steps.map((step, i) => {
        const [title, ...rest] = step.split(' — ');
        const detail = rest.join(' — ');
        return (
          <li key={step}>
            <Card className={s.card} appearance="outline">
              <CardHeader
                image={checklist ? <CheckmarkCircleRegular className={s.check} aria-hidden="true" /> : <span className={s.num}>{i + 1}</span>}
                header={<Subtitle2 as="h3">{title}</Subtitle2>}
                description={detail ? <Caption1 className={s.detail}>{detail}</Caption1> : undefined}
              />
            </Card>
          </li>
        );
      })}
    </ol>
  );
}
