import { fireEvent, render, screen } from '@testing-library/react-native';

import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';

describe('ScreenState', () => {
  it('loading: shows loading text', async () => {
    await render(<ScreenState kind="loading" />);
    expect(screen.getByText(lt.states.loading)).toBeTruthy();
  });

  it('error: shows message with a non-colour marker and retries on press', async () => {
    const onRetry = jest.fn();
    await render(<ScreenState kind="error" onRetry={onRetry} />);
    expect(screen.getByText(`⚠ ${lt.states.errorTitle}`)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.states.retry));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('error: has no retry button without a handler', async () => {
    await render(<ScreenState kind="error" />);
    expect(screen.queryByText(lt.states.retry)).toBeNull();
  });

  it('empty: shows title and hint', async () => {
    await render(<ScreenState kind="empty" title="Tuščia" hint="Užuomina" />);
    expect(screen.getByText('Tuščia')).toBeTruthy();
    expect(screen.getByText('Užuomina')).toBeTruthy();
  });
});
