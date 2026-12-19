import { classifyReply, type PhotoErrorKind } from '@/data/photo';
import { problemText, RETRY } from '@/features/photo/live-photo-screen';
import { lt } from '@/i18n/lt';

describe('a request the AI service refused (HTTP 400)', () => {
  it('is its own kind with its own text, not the generic "Atpažinti nepavyko"', () => {
    expect(classifyReply(502, { error: 'ai_rejected' })).toBe('rejected');
    const t = problemText({ kind: 'rejected' });
    expect(t.title).toBe(lt.photo.rejectedTitle);
    expect(t.title).not.toBe(lt.photo.failedTitle);
  });
  it('does not offer "Bandyti dar kartą": the same photo would be refused again; a passing failure still does', () => {
    expect(RETRY.has('rejected' as PhotoErrorKind)).toBe(false);
    expect(RETRY.has('failed')).toBe(true);
    expect(RETRY.has('busy')).toBe(true);
  });
});
