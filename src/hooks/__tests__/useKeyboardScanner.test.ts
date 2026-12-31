import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useKeyboardScanner } from '@/hooks/useKeyboardScanner';

describe('useKeyboardScanner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires onScan when rapid keystrokes end with Enter', () => {
    const onScan = vi.fn();
    renderHook(() => useKeyboardScanner({ enabled: true, onScan }));

    const code = '200000000042';
    for (const ch of code) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ch }));
      vi.advanceTimersByTime(10);
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(code);
  });

  it('ignores slow human typing', () => {
    const onScan = vi.fn();
    renderHook(() => useKeyboardScanner({ enabled: true, onScan }));

    for (const ch of '200000000042') {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ch }));
      vi.advanceTimersByTime(150);
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(onScan).not.toHaveBeenCalled();
  });

  it('ignores short streams below minLength', () => {
    const onScan = vi.fn();
    renderHook(() => useKeyboardScanner({ enabled: true, minLength: 6, onScan }));

    for (const ch of '1234') {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ch }));
      vi.advanceTimersByTime(10);
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(onScan).not.toHaveBeenCalled();
  });

  it('does not fire when disabled', () => {
    const onScan = vi.fn();
    renderHook(() => useKeyboardScanner({ enabled: false, onScan }));

    for (const ch of '200000000042') {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ch }));
      vi.advanceTimersByTime(10);
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(onScan).not.toHaveBeenCalled();
  });
});
