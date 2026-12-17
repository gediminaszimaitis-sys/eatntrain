import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import type { AppMode } from '@/config/app-mode';
import { RootGate } from '@/features/auth/root-gate';
import { lt } from '@/i18n/lt';
import { fakeAuthClient } from '@/test-utils/fake-auth';

const live: AppMode = { kind: 'live', url: 'https://x.supabase.co', key: 'sb_publishable_abcdefghijklmnop' };
const App = () => <Text>PROGRAMA</Text>;

const open = (client: ReturnType<typeof fakeAuthClient>, mode: AppMode = live) =>
  render(
    <RootGate mode={mode} client={client}>
      <App />
    </RootGate>,
  );

const fill = async (email: string, password: string) => {
  await fireEvent.changeText(screen.getByLabelText(lt.auth.email), email);
  await fireEvent.changeText(screen.getByLabelText(lt.auth.password), password);
};
const submit = () => fireEvent.press(screen.getByRole('button', { name: lt.auth.submit }));

describe('root gate', () => {
  it('shows the sketches as they are in the sketch build (no login)', async () => {
    await render(
      <RootGate mode={{ kind: 'sketch' }}>
        <App />
      </RootGate>,
    );
    expect(screen.getByText('PROGRAMA')).toBeTruthy();
  });

  it('shows a clear error, naming what is wrong, and never the app, when the settings are wrong', async () => {
    await render(
      <RootGate
        mode={{
          kind: 'misconfigured',
          problems: [
            { name: 'EXPO_PUBLIC_SUPABASE_URL', kind: 'missing' },
            { name: 'EXPO_PUBLIC_SUPABASE_KEY', kind: 'secret' },
          ],
        }}
      >
        <App />
      </RootGate>,
    );
    expect(screen.getByRole('heading', { name: lt.config.title })).toBeTruthy();
    expect(screen.getByText(`${lt.config.missing}: EXPO_PUBLIC_SUPABASE_URL`)).toBeTruthy();
    expect(screen.getByText(`${lt.config.secret}: EXPO_PUBLIC_SUPABASE_KEY`)).toBeTruthy();
    expect(screen.queryByText('PROGRAMA')).toBeNull();
  });

  it('shows loading first, then the login when nobody is signed in', async () => {
    const client = fakeAuthClient();
    await open(client);
    expect(await screen.findByLabelText(lt.auth.email)).toBeTruthy();
    expect(screen.queryByText('PROGRAMA')).toBeNull();
    expect(screen.queryByText(/registruot/i)).toBeNull(); // there is no sign-up
  });

  it('shows the loading state while the session is being read', async () => {
    const client = fakeAuthClient();
    let release: (v: { data: { session: null }; error: null }) => void = () => {};
    (client.getSession as jest.Mock).mockReturnValueOnce(new Promise((r) => (release = r)));
    await open(client);
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
    await act(async () => release({ data: { session: null }, error: null }));
    expect(await screen.findByLabelText(lt.auth.email)).toBeTruthy();
  });

  it('opens the app straight away when a session already exists (it survives a refresh)', async () => {
    await open(fakeAuthClient({ session: { email: 'a@example.invalid' } }));
    expect(await screen.findByText('PROGRAMA')).toBeTruthy();
    expect(screen.queryByLabelText(lt.auth.email)).toBeNull();
  });

  it('shows an error with "try again" when the session cannot be read', async () => {
    const client = fakeAuthClient({ sessionError: true });
    await open(client);
    expect(await screen.findByText(lt.states.errorTitle, { exact: false })).toBeTruthy();
    (client.getSession as jest.Mock).mockResolvedValueOnce({ data: { session: null }, error: null });
    await fireEvent.press(screen.getByRole('button', { name: lt.states.retry }));
    expect(await screen.findByLabelText(lt.auth.email)).toBeTruthy();
  });

  it('goes back to the login when the user signs out elsewhere', async () => {
    const client = fakeAuthClient({ session: { email: 'a@example.invalid' } });
    await open(client);
    await screen.findByText('PROGRAMA');
    await act(async () => {
      await client.signOut();
    });
    expect(await screen.findByLabelText(lt.auth.email)).toBeTruthy();
    expect(screen.queryByText('PROGRAMA')).toBeNull();
  });
});

describe('login screen', () => {
  it('asks for both fields before calling the server', async () => {
    const client = fakeAuthClient();
    await open(client);
    await screen.findByLabelText(lt.auth.email);
    await submit();
    expect(screen.getByText(`⚠ ${lt.auth.emailRequired}`)).toBeTruthy();
    expect(screen.getByText(`⚠ ${lt.auth.passwordRequired}`)).toBeTruthy();
    expect(client.signInWithPassword).not.toHaveBeenCalled();
  });

  it('signs in and opens the app', async () => {
    const client = fakeAuthClient();
    await open(client);
    await screen.findByLabelText(lt.auth.email);
    await fill('  a@example.invalid ', 'slaptazodis');
    await submit();
    expect(await screen.findByText('PROGRAMA')).toBeTruthy();
    expect(client.signInWithPassword).toHaveBeenCalledWith({ email: 'a@example.invalid', password: 'slaptazodis' });
  });

  it('says plainly that the details are wrong, without saying which one', async () => {
    await open(fakeAuthClient({ signIn: 'wrong' }));
    await screen.findByLabelText(lt.auth.email);
    await fill('a@example.invalid', 'blogas');
    await submit();
    expect(await screen.findByText(`⚠ ${lt.auth.wrongCredentials}`)).toBeTruthy();
    expect(screen.queryByText('PROGRAMA')).toBeNull();
  });

  it.each(['failed', 'throws'] as const)('shows a connection message when the server %s', async (mode) => {
    await open(fakeAuthClient({ signIn: mode }));
    await screen.findByLabelText(lt.auth.email);
    await fill('a@example.invalid', 'x');
    await submit();
    expect(await screen.findByText(`⚠ ${lt.auth.failed}`)).toBeTruthy();
  });

  it('shows that it is working and ignores a second press meanwhile', async () => {
    const client = fakeAuthClient();
    let release: (v: { error: null }) => void = () => {};
    (client.signInWithPassword as jest.Mock).mockReturnValueOnce(new Promise((r) => (release = r)));
    await open(client);
    await screen.findByLabelText(lt.auth.email);
    await fill('a@example.invalid', 'x');
    void submit(); // not awaited: the sign-in is still pending
    expect(await screen.findByRole('button', { name: lt.auth.submitting })).toBeTruthy();
    void fireEvent.press(screen.getByRole('button', { name: lt.auth.submitting }));
    expect(client.signInWithPassword).toHaveBeenCalledTimes(1);
    await act(async () => release({ error: null }));
    await waitFor(() => expect(screen.getByRole('button', { name: lt.auth.submit })).toBeTruthy());
  });
});
