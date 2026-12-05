import { Caption1, Divider, makeStyles, tokens } from '@fluentui/react-components';
import { DatabaseRegular } from '@fluentui/react-icons';
import { AppLink } from './AppLink';

const useStyles = makeStyles({
  footer: { marginTop: '48px', backgroundColor: tokens.colorNeutralBackground1 },
  inner: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '16px 24px 24px',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    color: tokens.colorNeutralForeground3,
  },
  left: { display: 'inline-flex', alignItems: 'center', gap: '8px' },
  links: { display: 'flex', flexWrap: 'wrap', gap: '16px' },
});

export function SiteFooter() {
  const s = useStyles();
  return (
    <footer className={s.footer}>
      <Divider />
      <div className={s.inner}>
        <Caption1 className={s.left}>
          <DatabaseRegular aria-hidden="true" />© {new Date().getFullYear()} parcelscrub · Data: NYC Open Data (DOB, HPD,
          OATH/ECB) · Not legal advice
        </Caption1>
        <Caption1 className={s.links}>
          <AppLink to="/legal/terms">Terms</AppLink>
          <AppLink to="/legal/privacy">Privacy</AppLink>
          <AppLink to="/legal/data-sources">Data sources</AppLink>
          <AppLink to="/developers">API</AppLink>
        </Caption1>
      </div>
    </footer>
  );
}
