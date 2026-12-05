import { useState, type FormEvent } from 'react';
import {
  Button,
  Caption1,
  Card,
  CardHeader,
  Field,
  Input,
  makeStyles,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  Subtitle2,
  tokens,
} from '@fluentui/react-components';
import { AlertOnRegular, MailRegular, SendRegular } from '@fluentui/react-icons';
import { watchPreviewSchema } from '@shared/schemas/validation.js';
import { WATCHDOG_BUMP_TRIAL_DAYS, WATCHDOG_PLANS } from '@shared/domain/pricing.js';
import { api, ApiError } from '../api';
import { AppLink } from './AppLink';

const useStyles = makeStyles({
  card: { padding: '16px', gap: '12px', boxShadow: 'var(--ps-elev-1)' },
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  muted: { color: tokens.colorNeutralForeground3 },
});

type Status =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'success'; email: string }
  | { kind: 'conflict' }
  | { kind: 'error'; message: string };

export function MonitorCapture({ bin, address }: { bin: string; address: string }) {
  const s = useStyles();
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = watchPreviewSchema.safeParse({ email, bin });
    if (!parsed.success) {
      const issue = parsed.error.issues.find((i) => i.path[0] === 'email') ?? parsed.error.issues[0];
      setFieldError(issue?.path[0] === 'email' ? 'Enter a valid email address, e.g. you@firm.com' : (issue?.message ?? 'Invalid input'));
      return;
    }
    setFieldError(null);
    setStatus({ kind: 'submitting' });
    try {
      await api.watchPreview(parsed.data);
      setStatus({ kind: 'success', email: parsed.data.email });
    } catch (err) {
      const apiErr = ApiError.from(err);
      if (apiErr.status === 409 || apiErr.code === 'CONFLICT') setStatus({ kind: 'conflict' });
      else if (apiErr.code === 'VALIDATION_ERROR') {
        setFieldError(apiErr.message);
        setStatus({ kind: 'idle' });
      } else setStatus({ kind: 'error', message: apiErr.message });
    }
  };

  return (
    <Card className={s.card}>
      <CardHeader
        image={<AlertOnRegular fontSize={24} color="var(--ps-accent)" aria-hidden="true" />}
        header={<Subtitle2>Monitor this building</Subtitle2>}
        description={<Caption1 className={s.muted}>Free alert preview for {address}</Caption1>}
      />
      {status.kind === 'success' ? (
        <MessageBar intent="success" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Check your inbox</MessageBarTitle>
            We sent a confirmation link to {status.email}. Confirm it to receive your first alert preview.
          </MessageBarBody>
        </MessageBar>
      ) : (
        <form className={s.form} onSubmit={(e) => void onSubmit(e)} noValidate>
          <Field
            label="Email"
            required
            validationState={fieldError ? 'error' : 'none'}
            validationMessage={fieldError ?? undefined}
            hint={fieldError ? undefined : 'Double opt-in · unsubscribe in one click'}
          >
            <Input
              type="email"
              value={email}
              placeholder="you@firm.com"
              contentBefore={<MailRegular />}
              onChange={(_, d) => {
                setEmail(d.value);
                if (fieldError) setFieldError(null);
                if (status.kind === 'conflict' || status.kind === 'error') setStatus({ kind: 'idle' });
              }}
              autoComplete="email"
            />
          </Field>
          {status.kind === 'conflict' && (
            <MessageBar intent="warning" layout="multiline">
              <MessageBarBody>
                <MessageBarTitle>Already subscribed</MessageBarTitle>
                This email is already watching BIN {bin}. Want daily diffs? <AppLink to="/watchdog">See Watchdog plans</AppLink>
              </MessageBarBody>
            </MessageBar>
          )}
          {status.kind === 'error' && (
            <MessageBar intent="error">
              <MessageBarBody>{status.message}</MessageBarBody>
            </MessageBar>
          )}
          <Button
            type="submit"
            appearance="secondary"
            icon={status.kind === 'submitting' ? <Spinner size="tiny" /> : <SendRegular />}
            disabled={status.kind === 'submitting'}
          >
            {status.kind === 'submitting' ? 'Sending…' : 'Send free alert preview'}
          </Button>
          <Caption1 className={s.muted}>
            Watchdog Single ${WATCHDOG_PLANS.single.priceUsd}/mo — first {WATCHDOG_BUMP_TRIAL_DAYS} days free
          </Caption1>
        </form>
      )}
    </Card>
  );
}
