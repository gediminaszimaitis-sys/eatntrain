import type { ReactNode } from 'react';

import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import type { SketchState } from './flags';

type Props = {
  title: string;
  state?: SketchState;
  onRetry: () => void;
  children: ReactNode;
  top?: ReactNode;
  bottomSafeArea?: boolean;
};

/** Shows the forced loading/error state for a sketch; otherwise renders the screen. "empty" is handled by each screen. */
export function SketchGate({ title, state, onRetry, children, top, bottomSafeArea }: Props) {
  if (state === 'loading' || state === 'error') {
    return (
      <Screen title={title} top={top} bottomSafeArea={bottomSafeArea}>
        {state === 'loading' ? <ScreenState kind="loading" /> : <ScreenState kind="error" onRetry={onRetry} />}
      </Screen>
    );
  }
  return <>{children}</>;
}
