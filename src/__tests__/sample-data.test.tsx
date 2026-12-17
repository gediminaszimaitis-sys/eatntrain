import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import LogScreen from '../../app/(tabs)/irasyti';
import FoodsScreen from '../../app/(tabs)/produktai';
import TrendsScreen from '../../app/(tabs)/pokytis';
import ProfileScreen from '../../app/(tabs)/profilis';
import ProductScreen from '../../app/produktas/[id]';
import { AuthProvider } from '@/features/auth/auth-context';
import { lt } from '@/i18n/lt';
import { fakeAuthClient } from '@/test-utils/fake-auth';
import { resetTestWorld, setParams, setSketch } from '@/test-utils/helpers';

beforeEach(resetTestWorld);

describe('"Pavyzdiniai duomenys" note', () => {
  const screens: [string, () => React.JSX.Element, Record<string, string>][] = [
    ['Diena', () => <DayScreen />, {}],
    ['Įrašyti', () => <LogScreen />, {}],
    ['Produktai', () => <FoodsScreen />, {}],
    ['Pokytis', () => <TrendsScreen />, {}],
    ['Profilis', () => <ProfileScreen />, {}],
    ['Produktas', () => <ProductScreen />, { id: 'obuolys' }],
  ];

  it.each(screens)('is on %s while it shows fictional data', async (_name, element, params) => {
    setParams(params);
    await render(element());
    expect(screen.getByTestId('sample-data-banner')).toBeTruthy();
    expect(screen.getByText(lt.env.sampleData)).toBeTruthy();
  });

  it('is on a product that is being edited too', async () => {
    setParams({ id: 'obuolys' });
    await render(<ProductScreen />);
    expect(screen.getAllByTestId('sample-data-banner')).toHaveLength(1);
  });

  it('is not shown instead of a forced loading or error state, where no data is shown', async () => {
    setSketch({ state: 'loading' });
    await render(<DayScreen />);
    expect(screen.queryByTestId('sample-data-banner')).toBeNull();
  });

  it('cannot be forgotten: every screen file that uses fictional data (src/mock) renders the note', () => {
    const files: string[] = [];
    const walk = (dir: string) =>
      readdirSync(dir).forEach((n) => {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx$/.test(n) && !n.startsWith('_layout')) files.push(p);
      });
    walk(join(__dirname, '../../app'));
    const usesMock = files.filter((f) => /from '@\/mock\//.test(readFileSync(f, 'utf8')));
    expect(usesMock.length).toBeGreaterThanOrEqual(6);
    for (const f of usesMock) {
      expect(readFileSync(f, 'utf8')).toMatch(/\bsampleData\b|<SampleDataBanner/);
    }
  });
});

describe('Profilis: account', () => {
  const renderLive = (client: ReturnType<typeof fakeAuthClient>) =>
    render(
      <AuthProvider client={client}>
        <ProfileScreen />
      </AuthProvider>,
    );

  it('shows the real e-mail and signs out for real', async () => {
    const client = fakeAuthClient({ session: { email: 'a@example.invalid' } });
    await renderLive(client);
    expect(await screen.findByText(`${lt.auth.signedInAs}: a@example.invalid`)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: new RegExp(lt.profile.signOut) })).toHaveLength(1); // the sketch one is gone
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(lt.profile.signOut) }));
    expect(client.signOut).toHaveBeenCalled();
  });

  it('says when signing out failed', async () => {
    const client = fakeAuthClient({ session: { email: 'a@example.invalid' }, signOutFails: true });
    await renderLive(client);
    await screen.findByText(`${lt.auth.signedInAs}: a@example.invalid`);
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(lt.profile.signOut) }));
    expect(await screen.findByText(`⚠ ${lt.auth.signOutFailed}`)).toBeTruthy();
  });

  it('has no account card in the sketch build', async () => {
    await render(<ProfileScreen />);
    expect(screen.queryByText(lt.auth.account)).toBeNull();
    expect(screen.getByRole('button', { name: new RegExp(lt.profile.signOut) })).toBeTruthy(); // the sketch button
  });
});
