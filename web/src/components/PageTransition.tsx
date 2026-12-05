import type { ReactNode } from 'react';
import { createMotionComponent, motionTokens } from '@fluentui/react-components';

const PageEnter = createMotionComponent({
  keyframes: [
    { opacity: 0, transform: 'translateY(12px)' },
    { opacity: 1, transform: 'translateY(0)' },
  ],
  duration: motionTokens.durationNormal,
  easing: motionTokens.curveDecelerateMid,
  reducedMotion: { duration: 1 },
});

/** Fade + 12px rise on every route change (Fluent motion honours prefers-reduced-motion). */
export function PageTransition({ routeKey, children }: { routeKey: string; children: ReactNode }) {
  return (
    <PageEnter key={routeKey}>
      <div>{children}</div>
    </PageEnter>
  );
}
