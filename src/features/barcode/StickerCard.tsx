import { BarcodeSvg } from './BarcodeSvg';
import { formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface StickerData {
  shopName: string;
  productName: string;
  manufacturerName: string;
  size: string | null;
  sellingPrice: number;
  mrp?: number | null;
  barcode: string;
  sku?: string;
}

/**
 * Sticker layout following the exact requested output sequence:
 *   Shop name → Product → Manufacturer → Size → Price → Barcode
 */
export function StickerCard({
  sticker,
  compact = false,
  className,
}: {
  sticker: StickerData;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'sticker-card flex flex-col justify-between overflow-hidden rounded border border-slate-300 bg-white text-center text-slate-900',
        compact ? 'px-2 py-1.5 text-[10px] leading-tight' : 'px-3 py-2.5 text-xs leading-snug',
        className,
      )}
    >
      <div className="space-y-0.5">
        <p className={cn('truncate font-bold uppercase tracking-wide text-slate-900', compact ? 'text-[9px]' : 'text-[11px]')}>
          {sticker.shopName}
        </p>
        <p className={cn('truncate font-semibold text-slate-900', compact ? 'text-[10.5px]' : 'text-sm')}>
          {sticker.productName}
        </p>
        <p className={cn('truncate text-slate-600', compact ? 'text-[9px]' : 'text-[11px]')}>
          {sticker.manufacturerName}
        </p>
        {sticker.size && (
          <p className={cn('font-medium text-slate-800', compact ? 'text-[9.5px]' : 'text-xs')}>
            Size: <span className="font-bold">{sticker.size}</span>
          </p>
        )}
        <p className={cn('font-bold text-slate-900', compact ? 'text-[11px]' : 'text-sm')}>
          {formatINR(sticker.sellingPrice)}
          {sticker.mrp && sticker.mrp > sticker.sellingPrice ? (
            <span className="ml-1 font-normal text-slate-500 line-through">
              {formatINR(sticker.mrp)}
            </span>
          ) : null}
        </p>
      </div>

      <div className="mt-1 flex flex-col items-center">
        <BarcodeSvg
          value={sticker.barcode}
          height={compact ? 26 : 36}
          width={compact ? 1.2 : 1.5}
          fontSize={compact ? 9 : 11}
        />
      </div>
    </div>
  );
}
