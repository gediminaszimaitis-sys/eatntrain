import { createElement, useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { lt } from '@/i18n/lt';
import { RADIUS } from '@/theme/layout';
import type { Decoder } from './decoder';

export type CameraStatus = 'starting' | 'live' | 'denied' | 'unavailable';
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

/**
 * The live camera (browser version): the back camera in a <video>, a downscaled frame is read about 7 times a second. The camera is
 * always switched off when the view goes away. Where there is no camera or no permission, the status says so and the screen offers
 * the photo and typing instead.
 */
export function CameraView({ decoder, onText, onStatus, torch, attempt }: CameraProps) {
  const video = useRef<HTMLVideoElement | null>(null);
  const track = useRef<TorchTrack | null>(null);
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

    const stop = () => {
      stopped = true;
      if (timer) clearTimeout(timer);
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
      const t = stream.getVideoTracks()[0] as TorchTrack | undefined;
      track.current = t ?? null;
      const canTorch = !!(t?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch;
      // continuous focus where the phone offers it (not every one does)
      try {
        await t?.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] });
      } catch {
        /* the phone does not offer it: nothing to do */
      }
      handlers.current.onStatus('live', { torch: canTorch });

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let busy = false;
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
            if (!stopped) for (const text of found) handlers.current.onText(text);
          } catch {
            /* one bad frame: the next one is tried */
          } finally {
            busy = false;
          }
        }
        if (!stopped) timer = setTimeout(() => void tick(), FRAME_MS);
      };
      void tick();
    })();

    return stop;
  }, [decoder, attempt]);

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
  box: { height: 240, borderRadius: RADIUS, overflow: 'hidden', backgroundColor: '#000' },
  guide: { position: 'absolute', left: '10%', right: '10%', top: '50%', height: 2, backgroundColor: 'rgba(255,255,255,0.7)' },
});
