import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeSvgProps {
  value: string;
  height?: number;
  width?: number;
  fontSize?: number;
  displayValue?: boolean;
  className?: string;
}

/**
 * Renders a crisp vector Code 128 barcode via JsBarcode.
 * Numeric even-length values automatically use Code 128 Set C (compact, scans well on A4 stickers).
 */
export function BarcodeSvg({
  value,
  height = 38,
  width = 1.6,
  fontSize = 11,
  displayValue = true,
  className,
}: BarcodeSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || !value) return;
    try {
      JsBarcode(el, value, {
        format: 'CODE128',
        lineColor: '#0f172a',
        background: '#ffffff',
        width,
        height,
        displayValue,
        fontSize,
        fontOptions: 'bold',
        font: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        textMargin: 2,
        margin: 4,
      });
    } catch {
      el.replaceChildren();
    }
  }, [value, height, width, fontSize, displayValue]);

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={`Barcode ${value}`}
      className={className}
      style={{ maxWidth: '100%', height: 'auto' }}
    />
  );
}
