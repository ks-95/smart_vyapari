import { useEffect, useRef } from 'react';

export interface KeyboardScannerOptions {
  enabled?: boolean;
  /** Minimum barcode length to accept. Defaults to 4. */
  minLength?: number;
  /** Max time (ms) between consecutive keystrokes from a hardware scanner. Defaults to 60ms. */
  maxIntervalMs?: number;
  onScan: (value: string) => void;
}

/**
 * Detects USB / Bluetooth barcode scanners that emulate a keyboard (sending
 * characters rapidly followed by Enter). Normal human typing is ignored.
 */
export function useKeyboardScanner({
  enabled = true,
  minLength = 4,
  maxIntervalMs = 60,
  onScan,
}: KeyboardScannerOptions) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    let buffer = '';
    let lastTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      const now = Date.now();
      const elapsed = now - lastTime;

      if (e.key === 'Enter') {
        const scanned = buffer.trim();
        buffer = '';
        lastTime = 0;
        if (scanned.length >= minLength && elapsed <= maxIntervalMs * 2) {
          e.preventDefault();
          onScanRef.current(scanned);
        }
        return;
      }

      if (e.key.length === 1) {
        if (elapsed > maxIntervalMs) {
          buffer = '';
        }
        // Only intercept rapid streams when outside text inputs, OR keep buffering
        // silently so a barcode scanned anywhere on the screen still fires.
        if (!isEditable || elapsed <= maxIntervalMs) {
          buffer += e.key;
          lastTime = now;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, minLength, maxIntervalMs]);
}
