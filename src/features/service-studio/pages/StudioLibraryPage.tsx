/**
 * Service Studio library — the church's own songs, devotionals,
 * announcements and screen looks.
 *
 * Everything here is typed or pasted by the church. Nothing is fetched from
 * a lyric catalogue or a publisher, and nothing is generated or rewritten:
 * what the church enters is what the screen shows.
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText, ImagePlus, Megaphone, Music, Palette, Plus, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { usePermission } from '@/hooks/usePermission';
import { cn } from '@/lib/cn';
import { mediaAssetsApi } from '@/features/campaigns/api/campaigns.api';
import { downscaleImage } from '@/lib/imageDownscale';
import { errorMessage, studioApi } from '../api/serviceStudio.api';
import type {
  AnnouncementData, ContentKind, DevotionalData, SongData, StudioContent,
} from '../api/serviceStudio.api';
import type { LiveContent, ThemeDef } from '../core/contracts';
import { StageFrame } from '../components/StageFrame';
import { apiOrigin } from '../lib/origin';
import { parseLyrics } from '../lib/lyrics';

type TabKey = 'songs' | 'devotionals' | 'announcements' | 'themes';
const TABS: Array<{ key: TabKey; kind: ContentKind; label: string; icon: typeof Music; noun: string }> = [
  { key: 'songs', kind: 'SONG', label: 'Songs', icon: Music, noun: 'song' },
  { key: 'devotionals', kind: 'DEVOTIONAL', label: 'Devotionals', icon: FileText, noun: 'devotional' },
  { key: 'announcements', kind: 'ANNOUNCEMENT', label: 'Announcements', icon: Megaphone, noun: 'announcement' },
  { key: 'themes', kind: 'THEME', label: 'Screen looks', icon: Palette, noun: 'look' },
];

const field = 'h-10 w-full rounded-md border border-slate-300 px-3 text-sm';
const area = 'w-full rounded-md border border-slate-300 px-3 py-2 text-sm';
const labelClass = 'mb-1 block text-sm font-medium text-slate-800';

interface Draft {
  id: string | null;
  kind: ContentKind;
  title: string;
  data: Record<string, any>;
}

const BLANK: Record<ContentKind, () => Record<string, any>> = {
  SONG: () => ({ author: '', attribution: '', sections: [{ id: 's1', label: 'Verse 1', text: '' }], arrangement: ['s1'], linesPerSlide: 4 } satisfies SongData),
  DEVOTIONAL: () =>
    ({
      date: new Date().toISOString().slice(0, 10), edition: 'Rhapsody of Realities', language: 'English', attribution: '', sourceUrl: '',
      sections: [
        { label: 'Theme scripture', text: '' },
        { label: 'Message', text: '' },
        { label: 'Prayer / Confession', text: '' },
        { label: 'Further study', text: '' },
      ],
    } satisfies DevotionalData),
  ANNOUNCEMENT: () => ({ body: '' } satisfies AnnouncementData),
  THEME: () => ({
    layout: 'full', fontFamily: 'sans', textColor: '#FFFFFF', referenceColor: '#FCD34D',
    background: { kind: 'solid', color: '#0B1220' }, box: { color: '#000000', opacity: 0 },
    align: 'center', verticalAlign: 'middle', referencePosition: 'bottom', maxFontVh: 9, minFontVh: 4,
    paddingPct: 6, textShadow: false, uppercase: false, logoUrl: null,
  }),
};

const SAMPLE: LiveContent = {
  cueId: null, type: 'scripture', title: 'Romans 8:28', subtitle: 'King James Version', slides: [
    { verses: [{ n: 28, text: 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.' }] },
  ], slideIndex: 0, origin: 'manual', publishedAtMs: 1, attribution: 'King James Version (public domain)',
};

async function uploadImage(file: File): Promise<string> {
  const res = await mediaAssetsApi.uploadMediaAsset(await downscaleImage(file));
  return `/uploads/${res.data.storageKey}`;
}

function ImageButton({ onUploaded, label }: { onUploaded: (path: string) => void; label: string }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:border-indigo-400">
      <ImagePlus className="h-4 w-4" />
      {busy ? 'Uploading…' : label}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          try {
            onUploaded(await uploadImage(file));
          } catch {
            toast({ title: 'Could not upload that image', description: 'Try a PNG or JPG.', variant: 'error' });
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}

// ── editors ──────────────────────────────────────────────────────────

function SongEditor({ draft, set }: { draft: Draft; set: (data: Record<string, any>) => void }) {
  const song = draft.data as SongData;
  const [paste, setPaste] = useState('');
  const patch = (p: Partial<SongData>) => set({ ...song, ...p });
  const nextId = () => `s${Math.max(0, ...song.sections.map((s) => Number(s.id.replace(/\D/g, '')) || 0)) + 1}`;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={labelClass}>Author</span>
          <input className={field} value={song.author ?? ''} onChange={(e) => patch({ author: e.target.value })} />
        </label>
        <label>
          <span className={labelClass}>Copyright / licence line</span>
          <input className={field} value={song.attribution ?? ''} onChange={(e) => patch({ attribution: e.target.value })} placeholder="e.g. Public domain, or © and your licence number" />
        </label>
      </div>

      <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Paste lyrics to fill the sections</summary>
        <textarea
          className={cn(area, 'mt-2')}
          rows={6}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder={'Verse 1\nAmazing grace…\n\nChorus\nMy chains are gone…'}
        />
        <p className="mt-1 text-xs text-slate-500">Leave a blank line between sections. A line such as “Chorus” or “Verse 2” names the section. Only add lyrics your church is licensed to display.</p>
        <Button
          size="sm"
          variant="secondary"
          className="mt-2"
          disabled={!paste.trim()}
          onClick={() => {
            const parsed = parseLyrics(paste);
            if (parsed.sections.length) {
              patch(parsed);
              setPaste('');
            }
          }}
        >
          Fill sections
        </Button>
      </details>

      <div className="space-y-3">
        {song.sections.map((section, i) => (
          <div key={section.id} className="rounded-lg border border-slate-200 p-3">
            <div className="mb-2 flex items-center gap-2">
              <input
                className="h-8 w-40 rounded-md border border-slate-300 px-2 text-sm font-medium"
                value={section.label}
                onChange={(e) => patch({ sections: song.sections.map((s, j) => (j === i ? { ...s, label: e.target.value } : s)) })}
              />
              <button
                type="button"
                className="ml-auto rounded p-1 text-rose-600 hover:bg-rose-50"
                aria-label="Remove section"
                onClick={() =>
                  patch({ sections: song.sections.filter((_, j) => j !== i), arrangement: song.arrangement.filter((id) => id !== section.id) })
                }
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <textarea
              className={area}
              rows={4}
              value={section.text}
              onChange={(e) => patch({ sections: song.sections.map((s, j) => (j === i ? { ...s, text: e.target.value } : s)) })}
            />
          </div>
        ))}
        <Button
          size="sm"
          variant="outline"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() => {
            const id = nextId();
            patch({ sections: [...song.sections, { id, label: 'Chorus', text: '' }], arrangement: [...song.arrangement, id] });
          }}
        >
          Add a section
        </Button>
      </div>

      <div>
        <span className={labelClass}>Order it is sung in</span>
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 p-2">
          {song.arrangement.length === 0 && <span className="px-1 text-xs text-slate-500">Tap sections below to build the order.</span>}
          {song.arrangement.map((id, i) => {
            const section = song.sections.find((s) => s.id === id);
            return (
              <span key={`${id}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-medium text-indigo-800">
                {section?.label ?? id}
                <button type="button" aria-label="Remove from order" onClick={() => patch({ arrangement: song.arrangement.filter((_, j) => j !== i) })}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {song.sections.map((s) => (
            <button
              key={s.id}
              type="button"
              className="rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:border-indigo-400"
              onClick={() => patch({ arrangement: [...song.arrangement, s.id] })}
            >
              + {s.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500">Repeat a chorus by adding it again. You can jump to any section during the service.</p>
      </div>

      <label className="block w-48">
        <span className={labelClass}>Lines per page</span>
        <select className={field} value={String(song.linesPerSlide ?? 4)} onChange={(e) => patch({ linesPerSlide: Number(e.target.value) })}>
          {[2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function DevotionalEditor({ draft, set }: { draft: Draft; set: (data: Record<string, any>) => void }) {
  const data = draft.data as DevotionalData;
  const patch = (p: Partial<DevotionalData>) => set({ ...data, ...p });
  const patchSection = (i: number, p: Partial<DevotionalData['sections'][number]>) =>
    patch({ sections: data.sections.map((s, j) => (j === i ? { ...s, ...p } : s)) });

  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
        Add only material your church is permitted to present — typed text, or pictures of the pages. It is shown exactly as
        you enter it; nothing is fetched from the publisher and nothing is reworded.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className={labelClass}>Date</span>
          <input type="date" className={field} value={data.date ?? ''} onChange={(e) => patch({ date: e.target.value })} />
        </label>
        <label>
          <span className={labelClass}>Publication</span>
          <input className={field} value={data.edition ?? ''} onChange={(e) => patch({ edition: e.target.value })} />
        </label>
        <label>
          <span className={labelClass}>Language</span>
          <input className={field} value={data.language ?? ''} onChange={(e) => patch({ language: e.target.value })} />
        </label>
        <label className="sm:col-span-2">
          <span className={labelClass}>Credit line shown on screen</span>
          <input className={field} value={data.attribution ?? ''} onChange={(e) => patch({ attribution: e.target.value })} placeholder="e.g. Rhapsody of Realities — LoveWorld Publishing" />
        </label>
        <label>
          <span className={labelClass}>Official link (optional)</span>
          <input className={field} value={data.sourceUrl ?? ''} onChange={(e) => patch({ sourceUrl: e.target.value })} placeholder="https://…" />
        </label>
      </div>

      {data.sections.map((section, i) => (
        <div key={i} className="rounded-lg border border-slate-200 p-3">
          <div className="mb-2 flex items-center gap-2">
            <input className="h-8 w-56 rounded-md border border-slate-300 px-2 text-sm font-medium" value={section.label} onChange={(e) => patchSection(i, { label: e.target.value })} />
            <button type="button" className="ml-auto rounded p-1 text-rose-600 hover:bg-rose-50" aria-label="Remove section" onClick={() => patch({ sections: data.sections.filter((_, j) => j !== i) })}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <textarea className={area} rows={4} value={section.text ?? ''} onChange={(e) => patchSection(i, { text: e.target.value })} placeholder="Type or paste this part" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {(section.imageUrls ?? []).map((url, k) => (
              <span key={url} className="relative">
                <img src={`${apiOrigin()}${url}`} alt="" className="h-16 w-24 rounded border border-slate-200 object-cover" />
                <button
                  type="button"
                  aria-label="Remove picture"
                  className="absolute -right-1.5 -top-1.5 rounded-full bg-white p-0.5 text-rose-600 shadow ring-1 ring-slate-200"
                  onClick={() => patchSection(i, { imageUrls: (section.imageUrls ?? []).filter((_, j) => j !== k) })}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <ImageButton label="Add a page picture" onUploaded={(path) => patchSection(i, { imageUrls: [...(section.imageUrls ?? []), path] })} />
          </div>
        </div>
      ))}
      <Button size="sm" variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => patch({ sections: [...data.sections, { label: 'Section', text: '' }] })}>
        Add a section
      </Button>
    </div>
  );
}

function AnnouncementEditor({ draft, set }: { draft: Draft; set: (data: Record<string, any>) => void }) {
  const data = draft.data as AnnouncementData;
  return (
    <div className="space-y-3">
      <label className="block">
        <span className={labelClass}>Words on screen</span>
        <textarea className={area} rows={5} value={data.body ?? ''} onChange={(e) => set({ ...data, body: e.target.value })} />
      </label>
      <div className="flex items-center gap-3">
        {data.imageUrl && <img src={`${apiOrigin()}${data.imageUrl}`} alt="" className="h-20 w-32 rounded border border-slate-200 object-cover" />}
        <ImageButton label={data.imageUrl ? 'Replace picture' : 'Add a picture or flyer'} onUploaded={(path) => set({ ...data, imageUrl: path })} />
        {data.imageUrl && (
          <Button size="sm" variant="ghost" onClick={() => set({ ...data, imageUrl: undefined })}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

function ThemeEditor({ draft, set }: { draft: Draft; set: (data: Record<string, any>) => void }) {
  const t = draft.data as Omit<ThemeDef, 'id' | 'schemaVersion' | 'name'>;
  const patch = (p: Record<string, unknown>) => set({ ...t, ...p });
  const preview = { ...t, id: 'preview', schemaVersion: 1, name: draft.title } as ThemeDef;
  const bg = t.background;
  const color = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-700">{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-8 w-14 cursor-pointer rounded border border-slate-300" />
    </label>
  );
  const pick = (label: string, value: string, options: Array<[string, string]>, onChange: (v: string) => void) => (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-700">{label}</span>
      <select className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-3">
        {pick('Where it is used', t.layout, [['full', 'Whole screen (projector / TV)'], ['lower-third', 'Lower third (over the camera on a stream)']], (v) =>
          patch(v === 'lower-third'
            ? { layout: v, background: { kind: 'transparent' }, box: { color: '#0B1220', opacity: 0.82 }, align: 'left', referencePosition: 'top', maxFontVh: 5, minFontVh: 3, paddingPct: 4 }
            : { layout: v, background: { kind: 'solid', color: '#0B1220' }, box: { color: '#000000', opacity: 0 }, align: 'center', referencePosition: 'bottom', maxFontVh: 9, minFontVh: 4, paddingPct: 6 })
        )}
        {pick('Lettering', t.fontFamily, [['sans', 'Clean'], ['serif', 'Classic (serif)'], ['rounded', 'Rounded'], ['condensed', 'Narrow']], (v) => patch({ fontFamily: v }))}
        {color('Text colour', t.textColor, (v) => patch({ textColor: v }))}
        {color('Reference colour', t.referenceColor, (v) => patch({ referenceColor: v }))}
        {pick('Background', bg.kind, [['solid', 'One colour'], ['gradient', 'Two-colour blend'], ['image', 'Picture'], ['transparent', 'See-through (for streams)']], (v) =>
          patch({
            background:
              v === 'solid' ? { kind: 'solid', color: '#0B1220' }
              : v === 'gradient' ? { kind: 'gradient', color: '#312E81', color2: '#0F172A', angle: 135 }
              : v === 'image' ? { kind: 'image', imageUrl: '', dim: 0.45 }
              : { kind: 'transparent' },
          })
        )}
        {bg.kind === 'solid' && color('Background colour', bg.color, (v) => patch({ background: { ...bg, color: v } }))}
        {bg.kind === 'gradient' && (
          <>
            {color('First colour', bg.color, (v) => patch({ background: { ...bg, color: v } }))}
            {color('Second colour', bg.color2, (v) => patch({ background: { ...bg, color2: v } }))}
          </>
        )}
        {bg.kind === 'image' && (
          <div className="space-y-2">
            <ImageButton label={bg.imageUrl ? 'Replace picture' : 'Upload a background picture'} onUploaded={(path) => patch({ background: { ...bg, imageUrl: path } })} />
            <label className="block text-sm">
              <span className="mb-1 block text-slate-700">Darken the picture so text stays readable</span>
              <input type="range" min={0} max={0.9} step={0.05} value={bg.dim} onChange={(e) => patch({ background: { ...bg, dim: Number(e.target.value) } })} className="w-full" />
            </label>
          </div>
        )}
        <label className="block text-sm">
          <span className="mb-1 block text-slate-700">Panel behind the text</span>
          <input type="range" min={0} max={1} step={0.05} value={t.box.opacity} onChange={(e) => patch({ box: { ...t.box, opacity: Number(e.target.value) } })} className="w-full" />
        </label>
        {t.box.opacity > 0 && color('Panel colour', t.box.color, (v) => patch({ box: { ...t.box, color: v } }))}
        <div className="grid grid-cols-2 gap-3">
          {pick('Line up text', t.align, [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], (v) => patch({ align: v }))}
          {pick('Reference goes', t.referencePosition, [['top', 'Above the text'], ['bottom', 'Below the text']], (v) => patch({ referencePosition: v }))}
          {t.layout === 'full' && pick('Up or down', t.verticalAlign, [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], (v) => patch({ verticalAlign: v }))}
        </div>
        <label className="block text-sm">
          <span className="mb-1 block text-slate-700">Largest text size</span>
          <input type="range" min={3} max={14} step={0.5} value={t.maxFontVh} onChange={(e) => patch({ maxFontVh: Number(e.target.value) })} className="w-full" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-slate-700">Smallest text size (never goes below this)</span>
          <input type="range" min={2} max={8} step={0.5} value={t.minFontVh} onChange={(e) => patch({ minFontVh: Number(e.target.value) })} className="w-full" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-slate-700">Space around the edge</span>
          <input type="range" min={2} max={12} step={0.5} value={t.paddingPct} onChange={(e) => patch({ paddingPct: Number(e.target.value) })} className="w-full" />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={t.textShadow} onChange={(e) => patch({ textShadow: e.target.checked })} /> Soft shadow behind text
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={t.uppercase} onChange={(e) => patch({ uppercase: e.target.checked })} /> ALL CAPITALS
        </label>
        <div className="flex items-center gap-3">
          {t.logoUrl && <img src={`${apiOrigin()}${t.logoUrl}`} alt="" className="h-10 rounded border border-slate-200 bg-slate-800 object-contain p-1" />}
          <ImageButton label={t.logoUrl ? 'Replace logo' : 'Add church logo'} onUploaded={(path) => patch({ logoUrl: path })} />
          {t.logoUrl && (
            <Button size="sm" variant="ghost" onClick={() => patch({ logoUrl: null })}>
              Remove
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-2 lg:sticky lg:top-4 lg:self-start">
        <StageFrame content={SAMPLE} theme={preview} label="Preview" />
        <p className="text-xs text-slate-500">This is exactly how the screen draws it. Check it on the real projector from where people sit before relying on it.</p>
      </div>
    </div>
  );
}

// ── page ─────────────────────────────────────────────────────────────

export function StudioLibraryPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canEdit = usePermission('service_studio.operate');
  const canConfigure = usePermission('service_studio.configure');
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get('tab')) ?? TABS[0]);
  const [draft, setDraft] = useState<Draft | null>(null);

  const contentQuery = useQuery({ queryKey: ['service-studio', 'content'], queryFn: () => studioApi.listContent(), retry: false });
  const items = (contentQuery.data ?? []).filter((c) => c.kind === tab.kind);

  useEffect(() => setDraft(null), [tab.key]);

  const save = useMutation({
    mutationFn: (d: Draft) => (d.id ? studioApi.updateContent(d.id, d.title, d.data) : studioApi.createContent(d.kind, d.title, d.data)),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['service-studio', 'content'] });
      setDraft({ id: saved.id, kind: saved.kind, title: saved.title, data: saved.data });
      toast({ title: 'Saved', variant: 'success' });
    },
    onError: (err) => toast({ title: errorMessage(err), variant: 'error' }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => studioApi.archiveContent(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['service-studio', 'content'] });
      setDraft(null);
      toast({ title: 'Removed from the library', variant: 'success' });
    },
    onError: (err) => toast({ title: errorMessage(err), variant: 'error' }),
  });

  const open = (item: StudioContent) => setDraft({ id: item.id, kind: item.kind, title: item.title, data: structuredClone(item.data) });
  const setData = (data: Record<string, any>) => setDraft((d) => (d ? { ...d, data } : d));

  return (
    <div>
      <PageHeader
        title="Service Studio library"
        subtitle="Your church’s songs, devotionals, announcements and screen looks"
        actions={
          <Link to="/service-studio">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>Back to the service</Button>
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setParams({ tab: t.key })}
            className={cn(
              '-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium',
              t.key === tab.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600 hover:text-slate-900'
            )}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>

      {contentQuery.isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : contentQuery.isError ? (
        <p className="py-12 text-center text-sm text-slate-600">{errorMessage(contentQuery.error, 'The library is not available.')}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-4 lg:self-start">
            <CardContent className="p-3">
              {canEdit && (
                <Button
                  className="mb-2 w-full"
                  variant="outline"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setDraft({ id: null, kind: tab.kind, title: '', data: BLANK[tab.kind]() })}
                >
                  New {tab.noun}
                </Button>
              )}
              {items.length === 0 ? (
                <p className="px-2 py-6 text-center text-sm text-slate-500">No {tab.label.toLowerCase()} yet.</p>
              ) : (
                <ul className="space-y-1">
                  {items.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => open(item)}
                        className={cn(
                          'w-full truncate rounded-lg px-3 py-2 text-left text-sm',
                          draft?.id === item.id ? 'bg-indigo-50 font-medium text-indigo-900' : 'text-slate-800 hover:bg-slate-50'
                        )}
                      >
                        {item.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-8">
            <CardContent className="p-5">
              {!draft ? (
                <p className="py-16 text-center text-sm text-slate-500">Choose one on the left, or add a new {tab.noun}.</p>
              ) : (
                <div className="space-y-5">
                  <label className="block">
                    <span className={labelClass}>{tab.kind === 'THEME' ? 'Name of this look' : 'Title'}</span>
                    <input className={field} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} autoFocus={!draft.id} />
                  </label>
                  {draft.kind === 'SONG' && <SongEditor draft={draft} set={setData} />}
                  {draft.kind === 'DEVOTIONAL' && <DevotionalEditor draft={draft} set={setData} />}
                  {draft.kind === 'ANNOUNCEMENT' && <AnnouncementEditor draft={draft} set={setData} />}
                  {draft.kind === 'THEME' && <ThemeEditor draft={draft} set={setData} />}
                  {canEdit && (
                    <div className="flex items-center gap-2 border-t border-slate-100 pt-4">
                      <Button onClick={() => save.mutate(draft)} isLoading={save.isPending} disabled={!draft.title.trim()}>
                        Save
                      </Button>
                      <Button variant="ghost" onClick={() => setDraft(null)}>
                        Close
                      </Button>
                      {draft.id && canConfigure && (
                        <Button variant="ghost" className="ml-auto text-rose-700" onClick={() => remove.mutate(draft.id!)} isLoading={remove.isPending} leftIcon={<Trash2 className="h-4 w-4" />}>
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
