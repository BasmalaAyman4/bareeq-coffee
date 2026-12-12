import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeQrImageData } from '@/lib/qr-decoder';

declare const __ASSET_VERSION__: string;
type Phase = 'camera' | 'playback' | 'decoder';
type Failure = { phase: Phase; name: string; message: string };
type CameraRun = {
  abort: AbortController;
  stream?: MediaStream;
  timer?: number;
  resumePlayback?: () => void;
};
type Status =
  | { kind: 'idle' | 'starting' | 'active' }
  | { kind: 'failed'; failure: Failure };

let cameraRequest: Promise<MediaStream> | undefined;

function release(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

async function acquireCamera(signal: AbortSignal) {
  // An open permission prompt cannot be cancelled. Let its owner dispose
  // of any late stream before asking the browser for another one.
  while (cameraRequest) await cameraRequest.catch(() => undefined);
  signal.throwIfAborted();
  const media = navigator.mediaDevices;
  const request = media
    .getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    })
    .catch((error) => {
      signal.throwIfAborted();
      if (
        error.name !== 'NotFoundError' &&
        error.name !== 'OverconstrainedError'
      )
        throw error;
      return media.getUserMedia({ audio: false, video: true });
    });
  cameraRequest = request;
  try {
    const stream = await request;
    if (signal.aborted) {
      release(stream);
      signal.throwIfAborted();
    }
    return stream;
  } finally {
    cameraRequest = undefined;
  }
}

function waitForFrame(video: HTMLVideoElement, signal: AbortSignal) {
  const ready = () =>
    video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
  if (ready()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearInterval(timer);
      clearTimeout(deadline);
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish(signal.reason);
    const timer = window.setInterval(() => {
      if (video.error)
        finish(new DOMException(video.error.message, 'MediaError'));
      else if (ready()) finish();
    }, 80);
    const deadline = window.setTimeout(
      () =>
        finish(
          new DOMException('No camera frame became available.', 'TimeoutError'),
        ),
      8000,
    );
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

export function useQrCamera(
  onDecoded: (text: string) => (() => void) | undefined,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const decoded = useRef(onDecoded);
  decoded.current = onDecoded;
  const runRef = useRef<CameraRun | undefined>(undefined);
  const completed = useRef(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [decoderStatus, setDecoderStatus] = useState<
    'waiting' | 'loading' | 'ready' | 'failed'
  >('waiting');
  const [decoderFailure, setDecoderFailure] = useState<Failure>();
  const [diagnostics, setDiagnostics] = useState<
    Record<string, string | boolean | number>
  >({});
  const [torch, setTorch] = useState({ supported: false, on: false });

  const stop = useCallback(() => {
    const run = runRef.current;
    runRef.current = undefined;
    run?.abort.abort();
    window.clearTimeout(run?.timer);
    release(run?.stream);
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const start = useCallback(async () => {
    const video = videoRef.current;
    if (!video || completed.current || document.hidden) return;
    if (runRef.current) {
      runRef.current.resumePlayback?.();
      return;
    }
    const run: CameraRun = {
      abort: new AbortController(),
    };
    const { signal } = run.abort;
    runRef.current = run;
    const debug =
      new URLSearchParams(location.search).get('scannerDebug') === '1';
    const trace = (
      stage: string,
      detail: Record<string, string | boolean | number> = {},
    ) => {
      if (!debug) return;
      setDiagnostics((previous) => ({
        ...previous,
        ...detail,
        stage,
        streamActive: run.stream?.active ?? false,
        tracks:
          run.stream
            ?.getVideoTracks()
            .map((track) => track.readyState)
            .join(', ') || 'none',
        attached: Boolean(video.srcObject),
        videoReadyState: video.readyState,
        width: video.videoWidth,
        height: video.videoHeight,
        playing: !video.paused,
      }));
    };
    if (debug)
      setDiagnostics({
        browser: navigator.userAgent,
        platform: navigator.platform,
        secureContext: window.isSecureContext,
        build: __ASSET_VERSION__,
        permission: 'pending',
      });
    setDecoderStatus('waiting');
    setDecoderFailure(undefined);
    trace('requesting camera', { videoMounted: video.isConnected });
    let phase: Phase = 'camera';
    setStatus({ kind: 'starting' });
    setTorch({ supported: false, on: false });

    const fail = (error: unknown) => {
      if (signal.aborted) return;
      const details = error as { name?: string; message?: string } | undefined;
      const failure = {
        phase,
        name: details?.name ?? 'Error',
        message: (details?.message ?? String(error)).replace(
          /https?:\/\/[^\s]*|[a-f0-9]{64}/gi,
          '[redacted]',
        ),
      };
      console.warn('Bareeq QR scanner', failure);
      trace(phase + ' failure', {
        errorName: failure.name,
        errorMessage: failure.message,
        ...(phase === 'camera' &&
        ['NotAllowedError', 'PermissionDeniedError'].includes(failure.name)
          ? { permission: 'denied' }
          : {}),
      });
      if (phase === 'decoder') {
        setDecoderStatus('failed');
        setDecoderFailure(failure);
        return;
      }
      stop();
      setTorch({ supported: false, on: false });
      setStatus({ kind: 'failed', failure });
    };

    try {
      if (!window.isSecureContext)
        throw new DOMException(
          'Camera access requires HTTPS.',
          'InsecureContext',
        );
      if (!navigator.mediaDevices?.getUserMedia)
        throw new DOMException(
          'Camera API is unavailable.',
          'NotSupportedError',
        );
      const stream = await acquireCamera(signal);
      if (signal.aborted) {
        release(stream);
        return;
      }
      run.stream = stream;
      trace('stream acquired', { permission: 'granted' });
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState !== 'live')
        throw new DOMException('No live video track.', 'NotFoundError');
      track.addEventListener(
        'ended',
        () => {
          phase = 'camera';
          fail(
            new DOMException('The camera stream ended.', 'NotReadableError'),
          );
        },
        { once: true, signal },
      );

      phase = 'playback';
      video.muted = true;
      video.playsInline = true;
      video.addEventListener(
        'loadedmetadata',
        () => trace('metadata loaded', { metadataLoaded: true }),
        { signal },
      );
      video.srcObject = stream;
      trace('stream attached');
      try {
        await video.play();
      } catch (error) {
        if (signal.aborted || (error as Error)?.name !== 'NotAllowedError')
          throw error;
        console.warn('Bareeq QR scanner', {
          phase,
          name: 'NotAllowedError',
          message: (error as Error).message,
        });
        setStatus({ kind: 'idle' });
        await new Promise<void>((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          });
          run.resumePlayback = () => {
            run.resumePlayback = undefined;
            setStatus({ kind: 'starting' });
            video.play().then(resolve, reject);
          };
        });
      }
      trace('play resolved', { playResolved: true });
      await waitForFrame(video, signal);
      if (signal.aborted) return;
      setStatus({ kind: 'active' });
      trace('preview ready', { firstFrameReady: true });
      // Torch support is optional and must never block preview playback.
      try {
        const capabilities = track.getCapabilities?.() as
          (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        setTorch({ supported: capabilities?.torch === true, on: false });
      } catch {
        // Some browsers expose getCapabilities without implementing it.
      }

      phase = 'decoder';
      setDecoderStatus('loading');
      trace('initializing bundled decoder');
      if (signal.aborted) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas decoding is unavailable.');
      setDecoderStatus('ready');
      trace('decode loop started');
      let frames = 0;
      const scan = () => {
        if (signal.aborted || document.hidden) return;
        if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
          try {
            const size = Math.min(video.videoWidth, video.videoHeight);
            const target = Math.min(480, size);
            if (canvas.width !== target || canvas.height !== target) {
              canvas.width = canvas.height = target;
            }
            ctx.drawImage(
              video,
              (video.videoWidth - size) / 2,
              (video.videoHeight - size) / 2,
              size,
              size,
              0,
              0,
              target,
              target,
            );
            const pixels = ctx.getImageData(0, 0, target, target);
            const text = decodeQrImageData(
              pixels.data,
              target,
              target,
              ++frames % 4 === 0,
            );
            const accepted = text ? decoded.current(text) : undefined;
            if (accepted) {
              completed.current = true;
              stop();
              accepted();
              return;
            }
          } catch (error) {
            fail(error);
            return;
          }
        }
        run.timer = window.setTimeout(scan, 120);
      };
      scan();
    } catch (error) {
      fail(error);
    }
  }, [stop]);

  useEffect(() => {
    const suspend = () => {
      stop();
      setTorch({ supported: false, on: false });
      setStatus({ kind: 'idle' });
    };
    const resume = () => {
      void start();
    };
    const onVisibility = () => (document.hidden ? suspend() : resume());
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', resume);
    // Strict Mode's throwaway effect must not open a permission prompt.
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) resume();
    });
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', resume);
      stop();
    };
  }, [start, stop]);

  async function toggleTorch() {
    const run = runRef.current;
    const track = run?.stream?.getVideoTracks()[0];
    if (!run || !track || !torch.supported) return;
    try {
      await track.applyConstraints({
        advanced: [{ torch: !torch.on } as MediaTrackConstraintSet],
      });
      if (runRef.current === run) setTorch({ supported: true, on: !torch.on });
    } catch {
      if (runRef.current === run) setTorch({ supported: false, on: false });
    }
  }

  const retry = () => {
    stop();
    void start();
  };
  return {
    videoRef,
    status,
    decoderStatus,
    decoderFailure,
    diagnostics,
    start,
    retry,
    torch,
    toggleTorch,
  };
}
