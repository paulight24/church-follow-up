import type { LiveContent, ThemeDef } from '../core/contracts';
import { SlideView } from '../core/SlideView';
import { apiOrigin } from '../lib/origin';
import { cn } from '@/lib/cn';

/**
 * A 16:9 preview of exactly what an output draws. A transparent theme sits
 * on a checkerboard so "nothing here" is visibly different from "black".
 */
export function StageFrame({
  content,
  theme,
  slideIndex,
  label,
  className,
}: {
  content: LiveContent | null;
  theme: ThemeDef;
  slideIndex?: number;
  label?: string;
  className?: string;
}) {
  const transparent = theme.background.kind === 'transparent';
  return (
    <div className={cn('relative overflow-hidden rounded-lg ring-1 ring-slate-300', className)} style={{ aspectRatio: '16 / 9' }}>
      <div
        className="absolute inset-0"
        style={
          transparent
            ? {
                backgroundColor: '#475569',
                backgroundImage:
                  'linear-gradient(45deg, #64748b 25%, transparent 25%), linear-gradient(-45deg, #64748b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #64748b 75%), linear-gradient(-45deg, transparent 75%, #64748b 75%)',
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0',
              }
            : undefined
        }
      />
      <div className="absolute inset-0">
        <SlideView content={content} theme={theme} assetOrigin={apiOrigin()} slideIndex={slideIndex} />
      </div>
      {label && (
        <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white">
          {label}
        </span>
      )}
    </div>
  );
}
