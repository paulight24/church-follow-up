/**
 * Member follow-along: the passage or lyric on the church screen, on a
 * phone, with no app to install and nothing to sign in to. Reached at
 * /follow/<church>. Works with no projector and no OBS at all.
 */
import { useEffect, useRef, useState } from 'react';
import { useDisplayFeed } from './useDisplayFeed';
import type { LiveContent } from './contracts';

interface Recent {
  key: number;
  title: string;
  subtitle?: string;
  text: string;
}

const MAX_RECENT = 12;

function contentText(content: LiveContent): string {
  return content.slides
    .map((s) => (s.verses ? s.verses.map((v) => `${v.n} ${v.text}`).join(' ') : s.text ?? ''))
    .filter(Boolean)
    .join(' ');
}

export function FollowScreen({ slug }: { slug: string | undefined }) {
  const { state, status } = useDisplayFeed({ slug, output: 'follow' });
  const [recent, setRecent] = useState<Recent[]>([]);
  const lastKey = useRef(0);

  useEffect(() => {
    document.title = 'Follow along';
  }, []);

  // Keep a short, bounded history of scripture shown — newest first.
  const live = state?.live ?? null;
  useEffect(() => {
    if (!live || live.type !== 'scripture' || live.publishedAtMs === lastKey.current) return;
    lastKey.current = live.publishedAtMs;
    setRecent((prev) => [{ key: live.publishedAtMs, title: live.title, subtitle: live.subtitle, text: contentText(live) }, ...prev].slice(0, MAX_RECENT));
  }, [live]);

  const slide = live?.slides[live.slideIndex] ?? null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-xl px-5 py-6">
        <div className="mb-5 flex items-center gap-2 text-sm text-slate-400">
          <span>Follow along</span>
          <span
            className={`ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${
              status === 'live' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${status === 'live' ? 'bg-emerald-400' : 'bg-slate-500'}`} />
            {status === 'live' ? 'Live' : status === 'reconnecting' ? 'Reconnecting…' : 'Waiting for the service'}
          </span>
        </div>

        <div className="min-h-[14rem] rounded-2xl bg-slate-900 p-6 shadow-lg ring-1 ring-white/5">
          {live && slide ? (
            <>
              <div className="mb-3 text-sm font-semibold text-amber-300">
                {live.type === 'scripture' ? live.title : slide.label ?? live.title}
                {live.subtitle && <span className="ml-2 font-normal text-slate-400">{live.subtitle}</span>}
              </div>
              {slide.imageUrl ? (
                <p className="text-slate-400">This part is shown on the church screen.</p>
              ) : (
                <p className="whitespace-pre-line text-xl leading-relaxed">
                  {slide.verses
                    ? slide.verses.map((v) => (
                        <span key={v.n}>
                          <sup className="mr-1 text-xs font-bold text-amber-300">{v.n}</sup>
                          {v.text}{' '}
                        </span>
                      ))
                    : slide.text}
                </p>
              )}
              {live.slides.length > 1 && (
                <div className="mt-4 text-xs text-slate-500">
                  {live.slideIndex + 1} of {live.slides.length}
                </div>
              )}
              {live.attribution && <div className="mt-3 text-xs text-slate-500">{live.attribution}</div>}
            </>
          ) : (
            <p className="text-slate-400">
              {status === 'live' ? 'Scripture and lyrics will appear here as the service goes on.' : 'Nothing is being shown right now.'}
            </p>
          )}
        </div>

        {recent.length > 1 && (
          <div className="mt-8">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Earlier in this service</h2>
            <ul className="space-y-3">
              {recent.slice(1).map((item) => (
                <li key={item.key} className="rounded-xl bg-slate-900/60 p-4 ring-1 ring-white/5">
                  <div className="text-sm font-semibold text-amber-200">{item.title}</div>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">{item.text}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
