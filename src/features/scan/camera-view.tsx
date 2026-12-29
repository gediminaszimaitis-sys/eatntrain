import { createElement, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { RADII } from '@/theme/shapes';
import { FIXED_COLORS } from '@/theme/tokens';
import type { Decoder } from './decoder';

/** `failed` = the reader (WASM) could not be loaded; `stopped` = the phone stopped the camera and it could not be started again. */
export type CameraStatus = 'starting' | 'live' | 'denied' | 'unavailable' | 'failed' | 'stopped';
export type CameraProps = {
  decoder: Decoder;
  /** Called with the text of every barcode a frame holds (the caller decides when it has seen enough). */
  onText: (text: string) => void;
  onStatus: (status: CameraStatus, extra?: { torch: boolean }) => void;
  torch: boolean;
  /** Changing the number starts the camera again (after "denied" the person may have allowed it). */
  attempt: number;
};

const FRAME_MS = 140;
const MAX_WIDTH = 960;

type TorchTrack = MediaStreamTrack;

const MAX_QUIET_RESTARTS = 3;
const BAD_FRAMES_IN_A_ROW = 15;

/** Whether a picture that is shown must be started again: the track has ended, or the video no longer plays / has no picture. */
export function cameraNeedsRestart(state: { trackState: string | null; paused: boolean; videoReady: number }): boolean {
  return state.trackState !== 'live' || state.paused || state.videoReady < 2;
}

/**
 * The live camera (browser version): the back camera in a <video>, a downscaled frame is read about 7 times a second. The camera is
 * always switched off when the view goes away. Where there is no camera or no permission, the status says so and the screen offers
 * the photo and typing instead.
 */
export function CameraView({ decoder, onText, onStatus, torch, attempt }: CameraProps) {
  const video = useRef<HTMLVideoElement | null>(null);
  const track = useRef<TorchTrack | null>(null);
  // Changing the number starts the camera again by itself (the phone stopped it, or the app came back from the background).
  const [round, setRound] = useState(0);
  const restarts = useRef(0);
  const handlers = useRef({ onText, onStatus });
  useEffect(() => {
    handlers.current = { onText, onStatus };
  });

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      handlers.current.onStatus('unavailable');
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stream: MediaStream | null = null;
    handlers.current.onStatus('starting');

    // Asks the browser to start the camera again (not while the page is hidden: it would only fail; it is done on return).
    const restart = () => {
      if (stopped) return;
      if (restarts.current >= MAX_QUIET_RESTARTS) {
        stop();
        handlers.current.onStatus('stopped');
        return;
      }
      restarts.current += 1;
      setRound((n) => n + 1);
    };
    const onEnded = () => {
      if (stopped) return;
      if (typeof document !== 'undefined' && document.hidden) return; // checked again when the page is shown
      restart();
    };
    const onShown = () => {
      if (stopped || typeof document === 'undefined' || document.hidden) return;
      const el = video.current;
      const t = track.current;
      if (!el || !t) return;
      if (cameraNeedsRestart({ trackState: t.readyState, paused: el.paused, videoReady: el.readyState })) {
        // the picture may only be paused: starting it again is enough; a track that has ended needs a new camera
        if (t.readyState === 'live') {
          el.play().catch(() => restart());
        } else restart();
      }
    };
    document.addEventListener('visibilitychange', onShown);
    window.addEventListener('pageshow', onShown);

    const stop = () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onShown);
      window.removeEventListener('pageshow', onShown);
      if (timer) clearTimeout(timer);
      track.current?.removeEventListener('ended', onEnded);
      stream?.getTracks().forEach((t) => t.stop());
      track.current = null;
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (e) {
        const name = e instanceof Error ? e.name : '';
        if (!stopped) handlers.current.onStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const el = video.current;
      if (!el) return;
      el.srcObject = stream;
      try {
        await el.play();
      } catch {
        stop();
        handlers.current.onStatus('unavailable');
        return;
      }
      // the reader must be there before the camera is called "live" (a missing WASM file used to look like a camera that sees nothing)
      try {
        await decoder.ready();
      } catch {
        stop();
        handlers.current.onStatus('failed');
        return;
      }
      if (stopped) return;
      const t = stream.getVideoTracks()[0] as TorchTrack | undefined;
      track.current = t ?? null;
      t?.addEventListener('ended', onEnded);
      const canTorch = !!(t?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch;
      // continuous focus where the phone offers it (not every one does)
      try {
        await t?.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] });
      } catch {
        /* the phone does not offer it: nothing to do */
      }
      handlers.current.onStatus('live', { torch: canTorch });
      // a camera that stays up for a while is a good one: the count of quick restarts starts again
      setTimeout(() => {
        if (!stopped) restarts.current = 0;
      }, 4000);

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let busy = false;
      let bad = 0;
      const tick = async () => {
        if (stopped) return;
        if (!busy && ctx && el.videoWidth > 0) {
          busy = true;
          try {
            const scale = Math.min(1, MAX_WIDTH / el.videoWidth);
            canvas.width = Math.round(el.videoWidth * scale);
            canvas.height = Math.round(el.videoHeight * scale);
            ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
            const found = await decoder.decodeFrame(ctx.getImageData(0, 0, canvas.width, canvas.height));
            bad = 0;
            if (!stopped) for (const text of found) handlers.current.onText(text);
          } catch {
            // one bad frame is skipped; many in a row mean the reader is broken, and that is said, not hidden
            bad += 1;
            if (bad >= BAD_FRAMES_IN_A_ROW && !stopped) {
              stop();
              handlers.current.onStatus('failed');
              return;
            }
          } finally {
            busy = false;
          }
        }
        if (!stopped) timer = setTimeout(() => void tick(), FRAME_MS);
      };
      void tick();
    })();

    return stop;
  }, [decoder, attempt, round]);

  useEffect(() => {
    track.current?.applyConstraints({ advanced: [{ torch } as MediaTrackConstraintSet] }).catch(() => undefined);
  }, [torch]);

  if (Platform.OS !== 'web') return null;
  return (
    <View style={styles.box} accessibilityLabel={lt.scan.cameraLabel}>
      {createElement('video', { ref: video, playsInline: true, muted: true, autoPlay: true, style: { width: '100%', height: '100%', objectFit: 'cover' } })}
      <View pointerEvents="none" style={styles.guide} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: 240, borderRadius: RADII.card, overflow: 'hidden', backgroundColor: FIXED_COLORS.cameraBackdrop },
  guide: { position: 'absolute', left: '10%', right: '10%', top: '50%', height: 2, backgroundColor: FIXED_COLORS.cameraGuide },
});
