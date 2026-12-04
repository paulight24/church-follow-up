import { Check, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { StudioDetection } from '../api/serviceStudio.api';

const STATUS_STYLE: Record<StudioDetection['status'], { label: string; className: string }> = {
  published: { label: 'On screen', className: 'bg-emerald-100 text-emerald-800' },
  approved: { label: 'Shown by you', className: 'bg-emerald-100 text-emerald-800' },
  suggested: { label: 'Suggestion', className: 'bg-amber-100 text-amber-800' },
  private: { label: 'Not shown', className: 'bg-slate-100 text-slate-600' },
  dismissed: { label: 'Dismissed', className: 'bg-slate-100 text-slate-500' },
};

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

/**
 * The private feed: everything the engine noticed and what it did about it.
 * This is the operator's view only — none of it is ever sent to a screen.
 */
export function DetectionFeed({
  detections,
  canOperate,
  onApprove,
  onDismiss,
  compact = false,
}: {
  detections: StudioDetection[];
  canOperate: boolean;
  onApprove: (id: string) => void;
  onDismiss: (id: string) => void;
  compact?: boolean;
}) {
  if (detections.length === 0) {
    return <p className="px-1 py-6 text-center text-sm text-slate-500">Scripture the pastor mentions will be listed here.</p>;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {detections.map((d) => {
        const style = STATUS_STYLE[d.status];
        const actionable = canOperate && Boolean(d.ref) && d.status !== 'dismissed';
        return (
          <li key={d.id} className="flex items-start gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn('font-medium text-slate-900', d.kind === 'invalid' && 'text-rose-700 line-through')}>{d.label}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', style.className)}>{style.label}</span>
                {d.kind === 'quotation' && d.score !== undefined && (
                  <span className="text-[11px] text-slate-500">{Math.round(d.score * 100)}% match</span>
                )}
              </div>
              {d.reason && <p className="mt-0.5 text-xs text-slate-500">{d.reason}</p>}
              {!compact && d.preview && <p className="mt-0.5 line-clamp-2 text-xs italic text-slate-500">“{d.preview}”</p>}
              <p className="mt-0.5 text-[11px] text-slate-400">{time(d.at)}</p>
            </div>
            {actionable && (
              <div className="flex shrink-0 gap-1">
                {d.status !== 'published' && d.status !== 'approved' && (
                  <button
                    type="button"
                    onClick={() => onApprove(d.id)}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    <Check className="h-3.5 w-3.5" /> Show
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDismiss(d.id)}
                  title={d.status === 'published' ? 'Mark as a wrong display' : 'Dismiss'}
                  className="inline-flex items-center rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  {d.status === 'published' && <span className="ml-1">Wrong</span>}
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
