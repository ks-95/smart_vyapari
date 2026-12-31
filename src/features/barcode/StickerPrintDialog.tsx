import { useCallback, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { StickerCard, type StickerData } from './StickerCard';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Select } from '@/components/ui/Form';

export interface PrintableItem extends StickerData {
  key: string;
  defaultCopies: number;
}

export type A4Template = '24' | '40';

/**
 * Preview & print dialog for A4 sticker sheets on any normal printer.
 * Full standalone scanner + print management page arrives in Phase 3.
 */
export function StickerPrintDialog({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: PrintableItem[];
}) {
  const [template, setTemplate] = useState<A4Template>('24');
  const [copiesByKey, setCopiesByKey] = useState<Record<string, number>>({});

  const getCopies = useCallback(
    (item: PrintableItem) => {
      const val = copiesByKey[item.key];
      return val !== undefined ? val : Math.max(1, item.defaultCopies);
    },
    [copiesByKey],
  );

  const expanded = useMemo(() => {
    const list: Array<{ uid: string; sticker: StickerData }> = [];
    for (const item of items) {
      const count = Math.min(200, Math.max(0, getCopies(item)));
      for (let i = 0; i < count; i++) {
        list.push({ uid: `${item.key}-${i}`, sticker: item });
      }
    }
    return list;
  }, [items, getCopies]);

  const totalStickers = expanded.length;
  const perPage = Number(template);
  const pages = Math.max(1, Math.ceil(totalStickers / perPage));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Print A4 barcode stickers"
      description="Uses your normal printer with standard A4 sticker sheets. Sticker order: Shop → Product → Manufacturer → Size → Price → Barcode."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button disabled={totalStickers === 0} onClick={() => window.print()}>
            <Printer aria-hidden />
            Print {totalStickers} {totalStickers === 1 ? 'sticker' : 'stickers'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <label htmlFor="a4-template" className="text-sm font-medium text-slate-700">
              A4 Layout
            </label>
            <Select
              id="a4-template"
              className="h-9 w-52 text-sm"
              value={template}
              onChange={(e) => setTemplate(e.target.value as A4Template)}
            >
              <option value="24">24 labels / page (3 × 8)</option>
              <option value="40">40 labels / page (4 × 10)</option>
            </Select>
          </div>
          <p className="text-xs font-medium text-slate-600">
            {totalStickers} stickers · ~{pages} A4 {pages === 1 ? 'sheet' : 'sheets'}
          </p>
        </div>

        <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
          {items.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-900">
                  {item.productName} · {item.manufacturerName}
                  {item.size ? ` · ${item.size}` : ''}
                </p>
                <p className="font-mono text-xs text-slate-500">{item.barcode}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <label className="text-xs text-slate-500" htmlFor={`qty-${item.key}`}>
                  Copies
                </label>
                <input
                  id={`qty-${item.key}`}
                  type="number"
                  min={0}
                  max={200}
                  inputMode="numeric"
                  className="h-9 w-16 rounded-md border border-slate-300 bg-white px-2 text-center text-sm"
                  value={getCopies(item)}
                  onChange={(e) => {
                    const next = Math.max(0, Math.min(200, Number(e.target.value) || 0));
                    setCopiesByKey((prev) => ({ ...prev, [item.key]: next }));
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Preview</p>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-dashed border-slate-300 bg-slate-100 p-3">
            {totalStickers === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">Set at least 1 copy to preview stickers.</p>
            ) : (
              <div
                className={
                  template === '24'
                    ? 'grid grid-cols-2 gap-2 sm:grid-cols-3'
                    : 'grid grid-cols-2 gap-1.5 sm:grid-cols-4'
                }
              >
                {expanded.slice(0, 12).map(({ uid, sticker }) => (
                  <StickerCard key={uid} sticker={sticker} compact={template === '40'} />
                ))}
              </div>
            )}
            {totalStickers > 12 && (
              <p className="mt-2 text-center text-xs text-slate-500">
                Showing first 12 of {totalStickers} stickers. All {totalStickers} will be printed.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated printable DOM tree (shown only in @media print) */}
      <div className="print-sheet-root hidden print:block" aria-hidden>
        <div className={template === '24' ? 'print-sheet-grid-24' : 'print-sheet-grid-40'}>
          {expanded.map(({ uid, sticker }) => (
            <StickerCard key={`p-${uid}`} sticker={sticker} compact={template === '40'} />
          ))}
        </div>
      </div>
    </Dialog>
  );
}
