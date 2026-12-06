import type { ReactNode } from 'react';
import { Badge, type BadgeProps } from '@fluentui/react-components';
import type { LocalLawState, TitleAlertLevel } from '@shared/types/entities.js';

type Tone = 'danger' | 'warning' | 'success' | 'neutral' | 'brand';

const toneProps: Record<Tone, Pick<BadgeProps, 'color' | 'appearance'>> = {
  danger: { color: 'danger', appearance: 'tint' },
  warning: { color: 'warning', appearance: 'tint' },
  success: { color: 'success', appearance: 'tint' },
  neutral: { color: 'informative', appearance: 'outline' },
  brand: { color: 'brand', appearance: 'tint' },
};

const DANGER = /default|active|unsafe|vacate|swo|overdue|unpaid|failed/i;
const WARNING = /open|pending|due|rendering|swarmp|hearing|conditions/i;
const SUCCESS = /issued|closed|resolved|safe|paid|ready|dismissed|filed|compliant/i;

export function toneForStatus(status: string): Tone {
  if (DANGER.test(status)) return 'danger';
  if (WARNING.test(status)) return 'warning';
  if (SUCCESS.test(status)) return 'success';
  return 'neutral';
}

export function toneForLocalLaw(state: LocalLawState): Tone {
  switch (state) {
    case 'unsafe':
    case 'overdue':
      return 'danger';
    case 'due-soon':
      return 'warning';
    case 'ok':
      return 'success';
    default:
      return 'neutral';
  }
}

export function toneForLevel(level: TitleAlertLevel): Tone {
  return level === 'severe' ? 'danger' : level === 'elevated' ? 'warning' : level === 'watch' ? 'brand' : 'neutral';
}

export function StatusBadge({
  tone,
  children,
  size = 'medium',
  className,
  title,
}: {
  tone: Tone;
  children: ReactNode;
  size?: BadgeProps['size'];
  className?: string;
  title?: string;
}) {
  return (
    <Badge shape="rounded" size={size} className={className} title={title} {...toneProps[tone]}>
      {children}
    </Badge>
  );
}
