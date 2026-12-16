// Before the interview starts: ask for the microphone and camera, preview the camera,
// and measure the voice level so the visitor can see they are heard. Nothing is sent anywhere.
import { useCallback, useEffect, useRef, useState } from 'react';

/** @typedef {'idle' | 'asking' | 'ok' | 'blocked'} Permission */

/**
 * @param {{ current: HTMLVideoElement | null }} videoRef where to show the camera preview
 * @returns {{ mic: Permission, cam: Permission, level: number, check: () => Promise<void>, stop: () => void }}
 */
export function useDeviceCheck(videoRef) {
  const [mic, setMic] = useState(/** @type {Permission} */ ('idle'));
  const [cam, setCam] = useState(/** @type {Permission} */ ('idle'));
  const [level, setLevel] = useState(0);
  const release = useRef(() => {});

  /** Release the devices so the interview call can take them over. */
  const stop = useCallback(() => {
    release.current();
    release.current = () => {};
  }, []);

  const check = useCallback(async () => {
    stop();
    setMic('asking');
    setCam('asking');
    let stream = null;
    let withCamera = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    } catch {
      // No camera, or the camera was refused: the interview still works with the microphone alone.
      withCamera = false;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        stream = null;
      }
    }
    if (!stream) {
      setMic('blocked');
      setCam('blocked');
      return;
    }
    setMic('ok');
    setCam(withCamera && stream.getVideoTracks().length > 0 ? 'ok' : 'blocked');

    const video = videoRef.current;
    if (video && withCamera) {
      video.srcObject = stream;
      video.play().catch(() => {});
    }
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 512;
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const v of samples) peak = Math.max(peak, Math.abs(v - 128) / 128);
      setLevel(peak);
    }, 100);

    release.current = () => {
      clearInterval(timer);
      audio.close().catch(() => {});
      stream.getTracks().forEach((t) => t.stop());
      if (video && video.srcObject === stream) video.srcObject = null;
      setLevel(0);
    };
  }, [stop, videoRef]);

  useEffect(() => stop, [stop]);

  return { mic, cam, level, check, stop };
}
