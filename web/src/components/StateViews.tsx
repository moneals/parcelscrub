import type { ReactElement, ReactNode } from 'react';
import {
  Body1,
  Button,
  Card,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Skeleton,
  SkeletonItem,
  Title3,
  tokens,
} from '@fluentui/react-components';
import { ArrowClockwiseRegular } from '@fluentui/react-icons';
import type { ApiError } from '../api';

const useStyles = makeStyles({
  skeletonCard: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' },
  grid: { display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' },
  stack: { display: 'flex', flexDirection: 'column', gap: '16px' },
  row: { display: 'flex', gap: '12px', alignItems: 'center' },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
    gap: '10px',
    padding: '40px 24px',
    backgroundColor: tokens.colorNeutralBackground1,
  },
  emptyIcon: {
    width: '80px',
    height: '80px',
    borderRadius: '50%',
    display: 'grid',
    placeItems: 'center',
    backgroundColor: tokens.colorBrandBackground2,
    color: 'var(--ps-primary)',
    fontSize: '44px',
    marginBottom: '4px',
  },
  emptyBody: { maxWidth: '56ch', color: tokens.colorNeutralForeground3 },
});

export function CardGridSkeleton({ count = 4, label = 'Loading' }: { count?: number; label?: string }) {
  const s = useStyles();
  return (
    <div className={s.grid} aria-busy="true" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <Card key={i}>
          <Skeleton className={s.skeletonCard} aria-label={label}>
            <SkeletonItem shape="rectangle" style={{ height: 120 }} />
            <SkeletonItem size={20} style={{ width: '70%' }} />
            <SkeletonItem size={12} />
            <SkeletonItem size={12} style={{ width: '40%' }} />
          </Skeleton>
        </Card>
      ))}
    </div>
  );
}

export function PageSkeleton({ label = 'Loading record' }: { label?: string }) {
  const s = useStyles();
  return (
    <Skeleton className={s.stack} aria-busy="true" aria-label={label}>
      <div className={s.row}>
        <SkeletonItem shape="rectangle" style={{ width: 280, height: 180, flexShrink: 0 }} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <SkeletonItem size={32} style={{ width: '60%' }} />
          <SkeletonItem size={16} style={{ width: '40%' }} />
          <SkeletonItem size={24} />
        </div>
      </div>
      <div className={s.grid}>
        {Array.from({ length: 4 }, (_, i) => (
          <SkeletonItem key={i} shape="rectangle" style={{ height: 92 }} />
        ))}
      </div>
      {Array.from({ length: 6 }, (_, i) => (
        <SkeletonItem key={i} size={16} />
      ))}
    </Skeleton>
  );
}

export function ErrorState({ error, onRetry, title = "Couldn't load this record" }: { error: ApiError; onRetry?: () => void; title?: string }) {
  return (
    <MessageBar intent="error" layout="multiline" role="alert">
      <MessageBarBody>
        <MessageBarTitle>{title}</MessageBarTitle>
        {error.message}
      </MessageBarBody>
      {onRetry && (
        <MessageBarActions>
          <Button appearance="primary" size="small" icon={<ArrowClockwiseRegular />} onClick={onRetry}>
            Retry
          </Button>
        </MessageBarActions>
      )}
    </MessageBar>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactElement; title: string; body?: ReactNode; action?: ReactNode }) {
  const s = useStyles();
  return (
    <Card className={s.empty} appearance="outline">
      <span className={s.emptyIcon} aria-hidden="true">
        {icon}
      </span>
      <Title3 as="h3">{title}</Title3>
      {body && <Body1 className={s.emptyBody}>{body}</Body1>}
      {action}
    </Card>
  );
}
