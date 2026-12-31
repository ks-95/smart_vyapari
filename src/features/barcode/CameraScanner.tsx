import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { Camera, CameraOff, Loader2 } from 'lucide-react';
import { Alert } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';

interface CameraScannerProps {
  onScan: (value: string) => void;
  active: boolean;
  onActiveChange: (active: boolean) => void;
}

/**
 * Rear-camera barcode scanner powered by ZXing.
 * Properly releases the camera track whenever stopped or unmounted.
 */
export function CameraScanner({ onScan, active, onActiveChange }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const lastScanRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) {
      controlsRef.current?.stop();
      controlsRef.current = null;
      return;
    }

    let cancelled = false;
    setError(null);
    setStarting(true);

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera scanning needs a modern browser on HTTPS (or localhost).');
        }
        const reader = new BrowserMultiFormatReader();
        const videoEl = videoRef.current;
        if (!videoEl) return;

        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' } } },
          videoEl,
          (result, _err) => {
            if (!result) return;
            const value = result.getText().trim();
            const now = Date.now();
            // Avoid double-triggering on the exact same barcode while held in front of the lens.
            if (value === lastScanRef.current.value && now - lastScanRef.current.at < 1800) return;
            lastScanRef.current = { value, at: now };
            onScanRef.current(value);
          },
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (/permission|denied|notallowed/i.test(msg)) {
          setError('Camera permission was denied. Allow camera access in your browser settings, or enter the barcode manually.');
        } else if (/notfound|no video|device/i.test(msg)) {
          setError('No camera was found on this device. Use a USB scanner or manual barcode entry.');
        } else {
          setError(msg || 'Could not start the camera. Try manual barcode entry instead.');
        }
        onActiveChange(false);
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    void start();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [active, onActiveChange]);

  return (
    <div className="space-y-3">
      {error && <Alert tone="danger">{error}</Alert>}

      {active ? (
        <div className="space-y-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-300 bg-slate-950 sm:aspect-video">
            <video
              ref={videoRef}
              className="size-full object-cover"
              playsInline
              muted
              autoPlay
              aria-label="Barcode camera viewfinder"
            />
            {starting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 text-white">
                <Loader2 className="size-7 animate-spin" aria-hidden />
                <span className="text-sm">Starting camera…</span>
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
              <div className="h-28 w-full max-w-xs rounded-lg border-2 border-brand-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">Hold the barcode steadily inside the frame.</p>
            <Button variant="secondary" size="sm" onClick={() => onActiveChange(false)}>
              <CameraOff aria-hidden />
              Stop camera
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-brand-50 text-brand-700">
            <Camera className="size-6" aria-hidden />
          </div>
          <p className="text-sm font-medium text-slate-900">Scan with phone or laptop camera</p>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            Uses your rear camera on Android. USB/Bluetooth scanners work automatically without opening the
            camera.
          </p>
          <Button className="mt-4" onClick={() => onActiveChange(true)}>
            <Camera aria-hidden />
            Open camera scanner
          </Button>
        </div>
      )}
    </div>
  );
}
