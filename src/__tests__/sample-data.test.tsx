import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import LogScreen from '../../app/(tabs)/irasyti';
import FoodsScreen from '../../app/(tabs)/produktai';
import TrendsScreen from '../../app/(tabs)/pokytis';
import ProfileScreen from '../../app/(tabs)/profilis';
import ProductScreen from '../../app/produktas/[id]';
import { Text } from '@/components/text';
import { AuthProvider } from '@/features/auth/auth-context';
import { SketchFrame } from '@/features/env/sketch-frame';
import { lt } from '@/i18n/lt';
import { fakeAuthClient } from '@/test-utils/fake-auth';
import { resetTestWorld, setParams } from '@/test-utils/helpers';

beforeEach(resetTestWorld);

describe('"Pavyzdiniai duomenys" note: ONE, in the sketch frame', () => {
  const screens: [string, () => React.JSX.Element, Record<string, string>][] = [
    ['Diena', () => <DayScreen />, {}],
    ['Įrašyti', () => <LogScreen />, {}],
    ['Produktai', () => <FoodsScreen />, {}],
    ['Pokytis', () => <TrendsScreen />, {}],
    ['Profilis', () => <ProfileScreen />, {}],
    ['Produktas', () => <ProductScreen />, { id: 'obuolys' }],
  ];

  it('the frame of the sketch build shows the ribbon and the note once, and the screens inside it', async () => {
    await render(
      <SketchFrame>
        <Text>ekranas</Text>
      </SketchFrame>,
    );
    expect(screen.getByText(lt.env.ribbon)).toBeTruthy();
    expect(screen.getAllByText(lt.env.sampleData)).toHaveLength(1);
    expect(screen.getAllByTestId('sample-data-banner')).toHaveLength(1);
    expect(screen.getByText('ekranas')).toBeTruthy();
  });

  it.each(screens)('%s does not repeat the note (a tab kept behind another screen would show it twice)', async (_name, element, params) => {
    setParams(params);
    await render(element());
    expect(screen.queryByTestId('sample-data-banner')).toBeNull();
    expect(screen.queryByText(lt.env.sampleData)).toBeNull();
  });

  it('no screen file asks for its own note any more', () => {
    const files: string[] = [];
    const walk = (dir: string) =>
      readdirSync(dir).forEach((n) => {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx$/.test(n)) files.push(p);
      });
    walk(join(__dirname, '../../app'));
    walk(join(__dirname, '../components'));
    for (const f of files) expect(readFileSync(f, 'utf8')).not.toMatch(/\bsampleData\b|<SampleDataBanner/);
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
    expect(await screen.findByText(`${lt.auth.signOutFailed}`)).toBeTruthy();
  });

  it('has no account card in the sketch build', async () => {
    await render(<ProfileScreen />);
    expect(screen.queryByText(lt.auth.account)).toBeNull();
    expect(screen.getByRole('button', { name: new RegExp(lt.profile.signOut) })).toBeTruthy(); // the sketch button
  });
});
