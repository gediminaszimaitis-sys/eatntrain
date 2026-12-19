import { cameraNeedsRestart } from '@/features/scan/camera-view';

describe('cameraNeedsRestart (iPhone stops the camera when the app goes to the background)', () => {
  it('a live track with a playing picture is left alone', () => {
    expect(cameraNeedsRestart({ trackState: 'live', paused: false, videoReady: 4 })).toBe(false);
  });
  it('an ended track needs a new camera', () => {
    expect(cameraNeedsRestart({ trackState: 'ended', paused: false, videoReady: 4 })).toBe(true);
  });
  it('no track at all needs a new camera', () => {
    expect(cameraNeedsRestart({ trackState: null, paused: false, videoReady: 4 })).toBe(true);
  });
  it('a paused picture or one without a frame is not trusted', () => {
    expect(cameraNeedsRestart({ trackState: 'live', paused: true, videoReady: 4 })).toBe(true);
    expect(cameraNeedsRestart({ trackState: 'live', paused: false, videoReady: 1 })).toBe(true);
  });
});
