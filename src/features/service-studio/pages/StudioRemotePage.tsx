/**
 * Phone remote — the same controls as the console, sized for a thumb, for a
 * pastor at the pulpit or a volunteer away from the booth. It needs a
 * signed-in operator; it never listens and never shows the transcript.
 */
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight, Eraser, Hand, Search, Undo2 } from 'lucide-react';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { studioApi } from '../api/serviceStudio.api';
import { useOperatorSession } from '../lib/useOperatorSession';
import { StageFrame } from '../components/StageFrame';
import { DetectionFeed } from '../components/DetectionFeed';

export function StudioRemotePage() {
  const { toast } = useToast();
  const sessionQuery = useQuery({ queryKey: ['service-studio', 'session'], queryFn: studioApi.currentSession, retry: false });
  const session = sessionQuery.data ?? null;
  const notify = useCallback((message: string) => toast({ title: message, variant: 'error' }), [toast]);
  const { state, detections, command, socketStatus } = useOperatorSession(session, notify);
  const [lookup, setLookup] = useState('');

  const isLive = session?.status === 'LIVE';
  const live = state?.live ?? null;
  const pending = detections.filter((d) => d.status === 'suggested' && d.ref).slice(0, 6);

  const big = 'flex h-20 items-center justify-center gap-2 rounded-2xl text-lg font-semibold active:scale-[0.98] disabled:opacity-40';

  return (
    <div className="min-h-screen bg-slate-100 pb-10">
      <div className="mx-auto max-w-md px-4 py-4">
        <div className="mb-3 flex items-center gap-2">
          <Link to="/service-studio" className="rounded-lg p-2 text-slate-600 hover:bg-slate-200" aria-label="Back to Service Studio">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-slate-900">{session?.title ?? 'Service Studio'}</div>
            <div className="text-xs text-slate-500">
              {isLive ? (socketStatus === 'open' ? 'Live' : 'Reconnecting…') : 'No live service'}
            </div>
          </div>
        </div>

        {sessionQuery.isLoading ? (
          <div className="flex justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : !isLive || !state ? (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-600">
            Start the service from the Service Studio page, then come back here to control the screen.
          </p>
        ) : (
          <div className="space-y-3">
            <StageFrame content={live} theme={state.themes.projector} />
            <div className="text-center text-sm">
              <span className="font-medium text-slate-900">{live?.title ?? 'Nothing on screen'}</span>
              {live && live.slides.length > 1 && (
                <span className="ml-2 text-slate-500">
                  {live.slideIndex + 1} of {live.slides.length}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button type="button" className={cn(big, 'bg-white text-slate-800 ring-1 ring-slate-300')} onClick={() => void command({ type: 'prev' })}>
                <ChevronLeft className="h-6 w-6" /> Back
              </button>
              <button type="button" className={cn(big, 'bg-indigo-600 text-white')} onClick={() => void command({ type: 'next' })}>
                Next <ChevronRight className="h-6 w-6" />
              </button>
              <button
                type="button"
                className={cn(big, state.hold ? 'bg-amber-500 text-white' : 'bg-white text-slate-800 ring-1 ring-slate-300')}
                onClick={() => void command({ type: 'hold', on: !state.hold })}
              >
                <Hand className="h-6 w-6" /> {state.hold ? 'Release' : 'Hold'}
              </button>
              <button type="button" className={cn(big, 'bg-white text-rose-700 ring-1 ring-rose-200')} onClick={() => void command({ type: 'clear' })}>
                <Eraser className="h-6 w-6" /> Clear
              </button>
            </div>

            {state.interlude && (
              <button
                type="button"
                onClick={() => void command({ type: 'return' })}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-50 font-medium text-indigo-800 ring-1 ring-indigo-200"
              >
                <Undo2 className="h-5 w-5" /> Return to {state.interlude.content?.title ?? 'what was showing'}
              </button>
            )}

            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (lookup.trim() && (await command({ type: 'show_scripture', reference: lookup.trim() }))) setLookup('');
              }}
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
                <input
                  value={lookup}
                  onChange={(e) => setLookup(e.target.value)}
                  placeholder="John 3:16"
                  inputMode="text"
                  className="h-12 w-full rounded-xl border border-slate-300 pl-10 pr-3 text-base"
                />
              </div>
              <button type="submit" className="h-12 rounded-xl bg-slate-800 px-5 font-medium text-white disabled:opacity-40" disabled={!lookup.trim()}>
                Show
              </button>
            </form>

            {pending.length > 0 && (
              <div className="rounded-2xl bg-white px-4 py-2">
                <div className="pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Suggestions</div>
                <DetectionFeed
                  detections={pending}
                  canOperate
                  compact
                  onApprove={(id) => void command({ type: 'approve_detection', detectionId: id })}
                  onDismiss={(id) => void command({ type: 'dismiss_detection', detectionId: id })}
                />
              </div>
            )}

            {session && session.cues.length > 0 && (
              <div className="rounded-2xl bg-white p-2">
                {session.cues.map((cue) => (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={() => void command({ type: 'show_cue', cueId: cue.id })}
                    className={cn(
                      'flex w-full items-center justify-between rounded-xl px-3 py-3 text-left text-sm',
                      live?.cueId === cue.id ? 'bg-emerald-50 font-semibold text-emerald-900' : 'text-slate-800 active:bg-slate-100'
                    )}
                  >
                    <span className="truncate">{cue.title}</span>
                    <span className="ml-3 shrink-0 text-xs capitalize text-slate-400">{cue.type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
