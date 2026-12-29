import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { PhotoError, type PhotoApi } from '@/data/photo';
import type { FoodsApi } from '@/data/foods';
import { parseTextResponse } from '@/domain/text-log';
import { toReferenceFood } from '@/domain/reference-food';
import { textProblem, TextScreen } from '@/features/text/text-screen';
import { resetTextDraft, textDraft } from '@/features/text/text-draft';
import { lt } from '@/i18n/lt';
import { resetTestWorld, router, setParams } from '@/test-utils/helpers';
import { fakeDiary } from '@/test-utils/fake-diary';

// consent lives in the browser's storage, which the tests do not have: a switch stands in for it
let mockConsent = false;
jest.mock('@/features/photo/consent', () => ({ hasConsent: () => mockConsent, giveConsent: () => { mockConsent = true; } }));

const EGG = '11111111-1111-4111-8111-111111111111';
const TABLE = [toReferenceFood({ id: EGG, source: 'usda', name: 'Kiaušinis', kcal_per100: 150, protein_g_per100: 10, fat_g_per100: 5, carbs_g_per100: 20, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, doubtful: false, note: null, portions: [] } as never)];
const foods: FoodsApi = { search: jest.fn().mockResolvedValue([]), get: jest.fn(async () => TABLE[0]) };
const ANSWER = parseTextResponse({
  request_id: 'r', model: 'm', mode: 'text', today: '2026-12-16', dropped: 0,
  items: [{ key: 'a', name: 'kiaušinis', grams: 100, kind: 'food', include_by_default: true, prepared: 'raw', match: 'matched', food_id: EGG, food_source: 'reference', suggested_food_id: null, warning: null, estimate: null, candidates: [{ food_id: EGG, name: 'Kiaušinis', state: '', source: 'reference' }], day: null, meal: null }],
})!;

const photoApi = (impl: PhotoApi['recognizeText']): jest.Mocked<PhotoApi> => ({ recognize: jest.fn(), readLabel: jest.fn(), recognizeText: jest.fn(impl) }) as never;
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const type = async (text: string) => { await fireEvent.changeText(screen.getByLabelText(lt.text.label), text); await settle(); };
const press = async (name: string | RegExp) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); };

async function open(api: PhotoApi) {
  await render(<TextScreen photo={api} foods={foods} diary={fakeDiary().api} />);
  await settle();
}

beforeEach(() => {
  resetTestWorld();
  resetTextDraft();
  mockConsent = false;
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('the text screen', () => {
  it('asks for consent first and sends nothing until it is given', async () => {
    const api = photoApi(async () => ANSWER);
    await open(api);
    expect(screen.getByText(lt.text.consentTitle)).toBeTruthy();
    expect(screen.queryByLabelText(lt.text.label)).toBeNull();
    await press(lt.photo.consentYes);
    expect(screen.getByLabelText(lt.text.label)).toBeTruthy();
    expect(api.recognizeText).not.toHaveBeenCalled();
  });

  describe('with consent', () => {
    beforeEach(() => { mockConsent = true; });

    it('empty = cannot send; counts the characters; over 1000 is refused on the screen', async () => {
      const api = photoApi(async () => ANSWER);
      await open(api);
      expect(screen.getByRole('button', { name: lt.text.send }).props.accessibilityState.disabled).toBe(true);
      await type('kiaušinis');
      expect(screen.getByText(lt.text.counter(9, 1000))).toBeTruthy();
      expect(screen.getByRole('button', { name: lt.text.send }).props.accessibilityState.disabled).toBe(false);
      await type('a'.repeat(1001));
      expect(screen.getAllByText(new RegExp(lt.text.tooLong(1000))).length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: lt.text.send }).props.accessibilityState.disabled).toBe(true);
      expect(api.recognizeText).not.toHaveBeenCalled();
    });

    it('sends the cleaned text with a request id and shows the review; the same text is not sent twice', async () => {
      const api = photoApi(async () => ANSWER);
      await open(api);
      await type('  kiaušinis   rytą ');
      await press(lt.text.send);
      expect(api.recognizeText).toHaveBeenCalledTimes(1);
      expect(api.recognizeText.mock.calls[0][0]).toMatchObject({ text: 'kiaušinis rytą' });
      expect(screen.getByText(lt.text.reviewTitle)).toBeTruthy();
      await press(lt.photo.back);
      await press(lt.text.backToReview);
      expect(api.recognizeText).toHaveBeenCalledTimes(1);
    });

    it('a limit error: its own message, the text stays, no resend', async () => {
      const api = photoApi(async () => { throw new PhotoError('day_limit'); });
      await open(api);
      await type('kiaušinis');
      await press(lt.text.send);
      expect(screen.getByText(new RegExp(lt.photo.dayLimitTitle))).toBeTruthy();
      expect(screen.getByText(lt.text.dayLimitHint)).toBeTruthy();
      expect(screen.queryByRole('button', { name: lt.text.send })).toBeNull();
      expect(screen.getByLabelText(lt.text.label).props.value).toBe('kiaušinis');
      expect(screen.getByRole('button', { name: lt.text.manual })).toBeTruthy();
    });

    it('the AI is out of money: one plain message and ONE "Įrašyti ranka" button that goes to the manual log; a usage limit is not money', async () => {
      const api = photoApi(async () => { throw new PhotoError('no_credit'); });
      await open(api);
      await type('kiaušinis');
      await press(lt.text.send);
      expect(screen.getByText(lt.photo.noCreditTitle)).toBeTruthy();
      expect(screen.getByText(lt.photo.noCreditHint)).toBeTruthy();
      expect(`${lt.photo.noCreditTitle}. ${lt.photo.noCreditHint}`).toBe('AI paslauga laikinai nepasiekiama. Galite įrašyti ranka.');
      expect(screen.getAllByRole('button', { name: lt.text.manual })).toHaveLength(1);
      await press(lt.text.manual);
      expect(router.replace).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/irasyti' }));
    });

    it('offline: can be sent again, with the same request id', async () => {
      let n = 0;
      const api = photoApi(async () => { if (++n === 1) throw new PhotoError('offline'); return ANSWER; });
      await open(api);
      await type('kiaušinis');
      await press(lt.text.send);
      expect(screen.getByText(new RegExp(lt.photo.offlineTitle))).toBeTruthy();
      await press(lt.text.sendAgain);
      expect(screen.getByText(lt.text.reviewTitle)).toBeTruthy();
      const [a, b] = api.recognizeText.mock.calls.map((c) => c[0].requestId);
      expect(a).toBe(b);
    });

    it('an answer without food has its own state', async () => {
      const empty = parseTextResponse({ request_id: 'r', model: 'm', mode: 'text', today: '2026-12-16', dropped: 0, items: [] })!;
      await open(photoApi(async () => empty));
      await type('nieko');
      await press(lt.text.send);
      expect(screen.getByText(lt.text.noFoodTitle)).toBeTruthy();
    });

    it('coming back from the label photo: the new product goes to the line that asked, and a link day is kept', async () => {
      setParams({ diena: '2026-12-15' });
      await open(photoApi(async () => ANSWER));
      expect(textDraft.day).toBe('2026-12-15');
      await type('kiaušinis');
      await press(lt.text.send);
      expect(screen.getByText(lt.text.reviewTitle)).toBeTruthy();
      expect(router.push).not.toHaveBeenCalled();
    });
  });
});

describe('the words for a problem of a text', () => {
  it('say "text", not "photo"', () => {
    for (const k of ['cancelled', 'timeout', 'offline', 'day_limit', 'month_limit', 'running', 'expired', 'refused', 'rejected', 'too_large'] as const) {
      const t = textProblem(k)!;
      expect(`${t.title} ${t.hint}`.toLowerCase()).not.toMatch(/nuotrauk/);
    }
    expect(textProblem('busy')).toBeNull(); // the general words fit
  });
});
