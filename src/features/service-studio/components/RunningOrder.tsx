import { useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, FileText, Megaphone, Music, Plus, Square, Trash2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import type { CueType } from '../core/contracts';
import type { CueInput, StudioContent, StudioCue } from '../api/serviceStudio.api';

const ICONS: Record<CueType, typeof Music> = {
  scripture: BookOpen,
  song: Music,
  devotional: FileText,
  announcement: Megaphone,
  blank: Square,
};

const TYPE_LABEL: Record<CueType, string> = {
  scripture: 'Scripture',
  song: 'Song',
  devotional: 'Devotional',
  announcement: 'Announcement',
  blank: 'Blank screen',
};

/**
 * The service running order. Clicking an item puts it on screen; the small
 * controls reorder or remove it. Editing saves the whole ordered list.
 */
export function RunningOrder({
  cues,
  liveCueId,
  library,
  canOperate,
  isLive,
  saving,
  onShow,
  onChange,
}: {
  cues: StudioCue[];
  liveCueId: string | null;
  library: StudioContent[];
  canOperate: boolean;
  isLive: boolean;
  saving: boolean;
  onShow: (cueId: string) => void;
  onChange: (cues: CueInput[]) => void;
}) {
  const [adding, setAdding] = useState<CueType | null>(null);
  const [reference, setReference] = useState('');
  const [contentId, setContentId] = useState('');
  const [text, setText] = useState('');

  const asInput = (cue: StudioCue): CueInput => ({ id: cue.id, type: cue.type, title: cue.title, contentId: cue.contentId, payload: cue.payload });
  const current = cues.map(asInput);

  const move = (index: number, delta: number) => {
    const next = [...current];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const kindFor: Partial<Record<CueType, string>> = { song: 'SONG', devotional: 'DEVOTIONAL', announcement: 'ANNOUNCEMENT' };
  const options = adding ? library.filter((item) => item.kind === kindFor[adding]) : [];

  const add = () => {
    if (!adding) return;
    let cue: CueInput | null = null;
    if (adding === 'scripture' && reference.trim()) {
      cue = { type: 'scripture', title: reference.trim(), payload: { referenceText: reference.trim() } };
    } else if (adding === 'blank') {
      cue = { type: 'blank', title: 'Blank screen' };
    } else if (adding === 'announcement' && !contentId && text.trim()) {
      cue = { type: 'announcement', title: text.trim().slice(0, 60), payload: { body: text.trim() } };
    } else if (contentId) {
      const item = library.find((c) => c.id === contentId);
      if (item) cue = { type: adding, title: item.title, contentId: item.id };
    }
    if (!cue) return;
    onChange([...current, cue]);
    setAdding(null);
    setReference('');
    setContentId('');
    setText('');
  };

  return (
    <div>
      {cues.length === 0 ? (
        <p className="py-4 text-sm text-slate-500">
          Nothing planned yet. Add the songs, the devotional and any readings in the order they happen — or just preach, and
          scripture appears by itself.
        </p>
      ) : (
        <ol className="space-y-1.5">
          {cues.map((cue, index) => {
            const Icon = ICONS[cue.type];
            const live = cue.id === liveCueId;
            return (
              <li
                key={cue.id}
                className={cn(
                  'group flex items-center gap-2 rounded-lg border px-2.5 py-2',
                  live ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 bg-white'
                )}
              >
                <button
                  type="button"
                  disabled={!canOperate || !isLive}
                  onClick={() => onShow(cue.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left disabled:cursor-default"
                  title={isLive ? 'Put this on screen' : 'Start the service to put this on screen'}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', live ? 'text-emerald-600' : 'text-slate-400')} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">{cue.title}</span>
                    <span className="block text-[11px] text-slate-500">{live ? 'On screen now' : TYPE_LABEL[cue.type]}</span>
                  </span>
                </button>
                {canOperate && (
                  <span className="hidden shrink-0 items-center group-focus-within:flex group-hover:flex">
                    <button type="button" aria-label="Move up" disabled={index === 0 || saving} onClick={() => move(index, -1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" aria-label="Move down" disabled={index === cues.length - 1 || saving} onClick={() => move(index, 1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" aria-label="Remove" disabled={saving} onClick={() => onChange(current.filter((_, i) => i !== index))} className="rounded p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-30">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {canOperate && (
        <div className="mt-3">
          {adding === null ? (
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(TYPE_LABEL) as CueType[]).map((type) => {
                const Icon = ICONS[type];
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setAdding(type)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:border-indigo-400 hover:text-indigo-700"
                  >
                    <Plus className="h-3 w-3" />
                    <Icon className="h-3 w-3" />
                    {TYPE_LABEL[type]}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Add {TYPE_LABEL[adding].toLowerCase()}</div>
              {adding === 'scripture' && (
                <input
                  autoFocus
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && add()}
                  placeholder="e.g. John 3:16-18"
                  className="h-9 w-full rounded-md border border-slate-300 px-3 text-sm"
                />
              )}
              {(adding === 'song' || adding === 'devotional' || adding === 'announcement') && (
                <select value={contentId} onChange={(e) => setContentId(e.target.value)} className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm">
                  <option value="">{options.length ? 'Choose from the library…' : 'Nothing in the library yet'}</option>
                  {options.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              )}
              {adding === 'announcement' && !contentId && (
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="…or type a quick announcement"
                  rows={2}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              )}
              <div className="flex gap-2">
                <Button size="sm" onClick={add} isLoading={saving}>
                  Add
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
