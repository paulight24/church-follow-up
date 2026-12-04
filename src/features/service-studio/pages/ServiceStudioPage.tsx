/**
 * Service Studio — operator console.
 *
 * One screen for the person running the service: the running order on the
 * left, what the congregation sees in the middle, and what the system is
 * hearing on the right. Written for a volunteer, not an engineer: every
 * control says what it does to the screen.
 *
 * Nothing here starts a microphone, a socket or a timer until a service is
 * live and the operator presses "Start listening".
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ChevronRight, CircleDot, Ear, EarOff, Eraser, Hand, Library, Mic, MicOff, Play, Power, Search,
  Settings2, Square, Undo2, Wifi, WifiOff,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { usePermission } from '@/hooks/usePermission';
import { cn } from '@/lib/cn';
import { errorMessage, studioApi } from '../api/serviceStudio.api';
import type { CueInput, SessionSettings, StudioSession, TranscriptSource } from '../api/serviceStudio.api';
import type { AutomationMode } from '../core/contracts';
import { useOperatorSession } from '../lib/useOperatorSession';
import { useListening } from '../lib/useListening';
import { speechRecognitionSupported } from '../lib/speechSource';
import { StageFrame } from '../components/StageFrame';
import { RunningOrder } from '../components/RunningOrder';
import { DetectionFeed } from '../components/DetectionFeed';
import { ScreenLinks } from '../components/ScreenLinks';

const MODE_HELP: Record<AutomationMode, { label: string; help: string }> = {
  REHEARSAL: { label: 'Rehearsal', help: 'Listens and lists what it finds, but puts nothing on the screen. Use this alongside your normal projection to see how it does.' },
  ASSISTED: { label: 'Assisted', help: 'Suggests each passage; you tap Show to put it on the screen.' },
  AUTOMATIC: { label: 'Automatic', help: 'Spoken references go straight to the screen. You can still hold, correct or clear at any time.' },
};

const SPEECH_LANGS = [
  { value: 'en-US', label: 'English (US)' },
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'en-NG', label: 'English (Nigeria)' },
  { value: 'en-GH', label: 'English (Ghana)' },
  { value: 'en-ZA', label: 'English (South Africa)' },
  { value: 'en-KE', label: 'English (Kenya)' },
];

export function ServiceStudioPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canOperate = usePermission('service_studio.operate');
  const canConfigure = usePermission('service_studio.configure');

  const overviewQuery = useQuery({ queryKey: ['service-studio', 'overview'], queryFn: studioApi.overview });
  const enabled = overviewQuery.data?.settings.enabled === true;

  const sessionQuery = useQuery({
    queryKey: ['service-studio', 'session'],
    queryFn: studioApi.currentSession,
    enabled,
  });
  const libraryQuery = useQuery({ queryKey: ['service-studio', 'content'], queryFn: () => studioApi.listContent(), enabled });

  const session = sessionQuery.data ?? null;
  const notify = useCallback((message: string) => toast({ title: message, variant: 'error' }), [toast]);
  const operator = useOperatorSession(session, notify);
  const { state, detections, outputs, command } = operator;

  const listening = useListening({
    sessionId: session?.status === 'LIVE' ? session.id : null,
    sendSegment: operator.sendSegment,
    sendHeartbeat: operator.sendHeartbeat,
    onLeaseLost: operator.onLeaseLost,
    onMessage: (message, kind) => toast({ title: message, variant: kind === 'error' ? 'error' : 'info' }),
  });

  const [lookup, setLookup] = useState('');
  const [typed, setTyped] = useState('');
  const [speechLang, setSpeechLang] = useState('en-US');
  const [showSettings, setShowSettings] = useState(false);
  const [showScreens, setShowScreens] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);

  const setSession = (updated: StudioSession | null) => queryClient.setQueryData(['service-studio', 'session'], updated);
  const fail = (err: unknown) => toast({ title: errorMessage(err), variant: 'error' });

  const enable = useMutation({
    mutationFn: () => studioApi.updateSettings({ enabled: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['service-studio'] }),
    onError: fail,
  });
  const create = useMutation({
    mutationFn: () => studioApi.createSession({ title: 'Sunday Service', bibleTranslation: overviewQuery.data?.settings.defaultTranslation, transcriptSource: 'BROWSER_SPEECH' }),
    onSuccess: setSession,
    onError: fail,
  });
  const start = useMutation({ mutationFn: (id: string) => studioApi.start(id), onSuccess: setSession, onError: fail });
  const end = useMutation({
    mutationFn: (id: string) => studioApi.end(id),
    onSuccess: () => {
      listening.stop();
      setConfirmEnd(false);
      void queryClient.invalidateQueries({ queryKey: ['service-studio', 'session'] });
      toast({ title: 'Service ended. The screens are clear.', variant: 'success' });
    },
    onError: fail,
  });
  const update = useMutation({
    mutationFn: (patch: Parameters<typeof studioApi.updateSession>[1]) => studioApi.updateSession(session!.id, patch),
    onSuccess: setSession,
    onError: fail,
  });
  const saveCues = useMutation({
    mutationFn: (cues: CueInput[]) => studioApi.replaceCues(session!.id, cues),
    onSuccess: setSession,
    onError: fail,
  });
  const rotate = useMutation({ mutationFn: () => studioApi.rotateDisplayToken(session!.id), onSuccess: setSession, onError: fail });

  const isLive = session?.status === 'LIVE';
  const live = state?.live ?? null;

  // Keyboard: arrows page, Esc clears, H holds — never while typing in a field.
  useEffect(() => {
    if (!isLive || !canOperate) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'ArrowRight' || event.key === ' ' || event.key === 'PageDown') {
        event.preventDefault();
        void command({ type: 'next' });
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        void command({ type: 'prev' });
      } else if (event.key === 'Escape') {
        void command({ type: 'clear' });
      } else if (event.key.toLowerCase() === 'h') {
        void command({ type: 'hold', on: !(state?.hold ?? false) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLive, canOperate, command, state?.hold]);

  const themes = useMemo(() => {
    const presets = overviewQuery.data?.presetThemes ?? [];
    const custom = (libraryQuery.data ?? []).filter((c) => c.kind === 'THEME');
    return [
      ...presets.map((t) => ({ id: t.id, name: t.name, layout: t.layout })),
      ...custom.map((t) => ({ id: t.id, name: t.title, layout: (t.data.layout as string) ?? 'full' })),
    ];
  }, [overviewQuery.data, libraryQuery.data]);

  if (overviewQuery.isLoading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner size="lg" />
      </div>
    );
  }
  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <p className="text-slate-600">Service Studio is not available on this server yet.</p>
      </div>
    );
  }
  const overview = overviewQuery.data;

  // ── not turned on for this church ──────────────────────────────────
  if (!enabled) {
    return (
      <div>
        <PageHeader title="Service Studio" subtitle="Scripture, songs and the devotional on your church screen" />
        <Card className="mx-auto mt-6 max-w-2xl">
          <CardContent className="space-y-4 p-6">
            <h2 className="text-lg font-semibold text-slate-900">Put scripture on the screen as the pastor preaches</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-600">
              <li>The pastor says “Romans 8 verse 28” and the verse appears — no one has to search for it.</li>
              <li>Song lyrics, the daily devotional and announcements run from the same screen.</li>
              <li>Works with a laptop and a projector. A livestream overlay is optional.</li>
              <li>Members can follow along on their phones.</li>
            </ul>
            <p className="text-sm text-slate-600">
              It starts in <strong>Rehearsal</strong>: it listens and shows you what it would do, without changing your screen,
              until you choose otherwise.
            </p>
            {canConfigure ? (
              <Button onClick={() => enable.mutate()} isLoading={enable.isPending} leftIcon={<Power className="h-4 w-4" />}>
                Turn on Service Studio
              </Button>
            ) : (
              <p className="text-sm text-slate-500">Ask a church administrator to turn this on.</p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── no service yet ─────────────────────────────────────────────────
  if (!session) {
    return (
      <div>
        <PageHeader
          title="Service Studio"
          subtitle="Scripture, songs and the devotional on your church screen"
          actions={
            <Link to="/service-studio/library">
              <Button variant="outline" leftIcon={<Library className="h-4 w-4" />}>Library</Button>
            </Link>
          }
        />
        <Card className="mx-auto mt-6 max-w-xl">
          <CardContent className="space-y-4 p-6 text-center">
            {sessionQuery.isLoading ? (
              <Spinner />
            ) : (
              <>
                <h2 className="text-lg font-semibold text-slate-900">No service set up</h2>
                <p className="text-sm text-slate-600">Create one to plan the running order and open the screens.</p>
                {canOperate && (
                  <Button onClick={() => create.mutate()} isLoading={create.isPending} leftIcon={<Play className="h-4 w-4" />}>
                    Set up a service
                  </Button>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const settings = session.settings;
  const patchSettings = (patch: Partial<SessionSettings>) => update.mutate({ settings: patch });
  const slideCount = live?.slides.length ?? 0;
  const speechOk = speechRecognitionSupported();
  const projector = outputs.find((o) => o.output === 'projector');
  const screenOpen = (projector?.connections ?? 0) > 0;

  const submitLookup = async () => {
    if (!lookup.trim()) return;
    if (await command({ type: 'show_scripture', reference: lookup.trim() })) setLookup('');
  };
  const submitTyped = async () => {
    if (await listening.sendTyped(typed)) setTyped('');
  };

  return (
    <div>
      <PageHeader
        title={session.title}
        subtitle={isLive ? 'Live — what you do here changes the church screen' : 'Not started — plan the running order, then start'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/service-studio/library">
              <Button variant="outline" size="sm" leftIcon={<Library className="h-4 w-4" />}>Library</Button>
            </Link>
            <Button variant="outline" size="sm" onClick={() => setShowScreens(true)} leftIcon={<Wifi className="h-4 w-4" />}>
              Screens
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowSettings(true)} leftIcon={<Settings2 className="h-4 w-4" />}>
              Options
            </Button>
            {canOperate &&
              (isLive ? (
                <Button variant="danger" size="sm" onClick={() => setConfirmEnd(true)} leftIcon={<Square className="h-4 w-4" />}>
                  End service
                </Button>
              ) : (
                <Button size="sm" onClick={() => start.mutate(session.id)} isLoading={start.isPending} leftIcon={<Play className="h-4 w-4" />}>
                  Start service
                </Button>
              ))}
          </div>
        }
      />

      {/* Mode + health strip */}
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Mode</span>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
            {(Object.keys(MODE_HELP) as AutomationMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                disabled={!canOperate || update.isPending}
                onClick={() => update.mutate({ automationMode: mode })}
                title={MODE_HELP[mode].help}
                className={cn(
                  'rounded-md px-3 py-1 text-sm font-medium',
                  session.automationMode === mode ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                {MODE_HELP[mode].label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bible</span>
          <select
            value={session.bibleTranslation}
            disabled={!canOperate}
            onChange={(e) => (isLive ? void command({ type: 'set_translation', translation: e.target.value }) : update.mutate({ bibleTranslation: e.target.value }))}
            className="h-8 rounded-md border border-slate-300 px-2 text-sm"
          >
            {overview.translations.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('h-2 w-2 rounded-full', screenOpen ? 'bg-emerald-500' : 'bg-slate-300')} />
            {screenOpen ? 'Church screen is open' : 'Church screen not open'}
          </span>
          {isLive && (
            <span className="inline-flex items-center gap-1.5">
              {operator.socketStatus === 'open' ? <Wifi className="h-3.5 w-3.5 text-emerald-600" /> : <WifiOff className="h-3.5 w-3.5 text-amber-600" />}
              {operator.socketStatus === 'open' ? 'Connected' : 'Reconnecting…'}
            </span>
          )}
        </div>
        <p className="basis-full text-xs text-slate-500">{MODE_HELP[session.automationMode].help}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Running order */}
        <Card className="lg:col-span-3">
          <CardHeader className="px-4 py-3">
            <CardTitle className="text-base">Running order</CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            <RunningOrder
              cues={session.cues}
              liveCueId={live?.cueId ?? null}
              library={libraryQuery.data ?? []}
              canOperate={canOperate}
              isLive={isLive}
              saving={saveCues.isPending}
              onShow={(cueId) => void command({ type: 'show_cue', cueId })}
              onChange={(cues) => saveCues.mutate(cues)}
            />
          </CardContent>
        </Card>

        {/* Screen */}
        <div className="space-y-4 lg:col-span-5">
          <Card>
            <CardContent className="space-y-3 p-4">
              {state ? (
                <>
                  <StageFrame content={live} theme={state.themes.projector} label="Church screen" />
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium text-slate-900">{live ? live.title : 'Nothing on screen'}</span>
                    {live?.subtitle && <span className="text-slate-500">{live.subtitle}</span>}
                    {slideCount > 1 && live && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        {live.slideIndex + 1} of {slideCount}
                      </span>
                    )}
                    {state.hold && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">On hold</span>}
                    {live?.origin === 'auto' && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">Shown automatically</span>}
                  </div>
                </>
              ) : (
                <div className="flex justify-center py-12">
                  <Spinner />
                </div>
              )}

              {canOperate && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Button variant="outline" disabled={!isLive} onClick={() => void command({ type: 'prev' })} leftIcon={<ChevronLeft className="h-4 w-4" />}>
                    Back
                  </Button>
                  <Button disabled={!isLive} onClick={() => void command({ type: 'next' })} rightIcon={<ChevronRight className="h-4 w-4" />}>
                    Next
                  </Button>
                  <Button
                    variant={state?.hold ? 'primary' : 'outline'}
                    disabled={!isLive}
                    onClick={() => void command({ type: 'hold', on: !(state?.hold ?? false) })}
                    leftIcon={<Hand className="h-4 w-4" />}
                    title="Keep what is on screen; nothing changes automatically until released"
                  >
                    {state?.hold ? 'Release' : 'Hold'}
                  </Button>
                  <Button variant="outline" disabled={!isLive} onClick={() => void command({ type: 'clear' })} leftIcon={<Eraser className="h-4 w-4" />}>
                    Clear
                  </Button>
                </div>
              )}

              {state?.interlude && canOperate && (
                <button
                  type="button"
                  onClick={() => void command({ type: 'return' })}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100"
                >
                  <Undo2 className="h-4 w-4" />
                  Return to {state.interlude.content?.title ?? 'what was showing'}
                </button>
              )}

              {canOperate && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitLookup();
                  }}
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      value={lookup}
                      onChange={(e) => setLookup(e.target.value)}
                      disabled={!isLive}
                      placeholder={isLive ? 'Show a passage — type “John 3:16” and press Enter' : 'Start the service to show a passage'}
                      className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm disabled:bg-slate-50"
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={!isLive || !lookup.trim()}>
                    Show
                  </Button>
                </form>
              )}

              {live && slideCount > 1 && state && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {live.slides.map((slide, index) => (
                    <button
                      key={index}
                      type="button"
                      disabled={!canOperate}
                      onClick={() => void command({ type: 'goto_slide', index })}
                      className={cn(
                        'w-28 shrink-0 rounded-md border p-1.5 text-left text-[11px] leading-snug',
                        index === live.slideIndex ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:border-slate-400'
                      )}
                    >
                      <span className="block font-semibold text-slate-700">{slide.label ?? `Page ${index + 1}`}</span>
                      <span className="line-clamp-3 text-slate-500">
                        {slide.verses ? slide.verses.map((v) => `${v.n} ${v.text}`).join(' ') : slide.imageUrl ? 'Image' : slide.text}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {state && (
            <Card>
              <CardContent className="grid gap-4 p-4 sm:grid-cols-2">
                <div>
                  <StageFrame content={live} theme={state.themes.overlay} label="Stream overlay" />
                </div>
                <div className="space-y-3 text-sm">
                  {(['projector', 'overlay'] as const).map((output) => (
                    <label key={output} className="block">
                      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {output === 'projector' ? 'Church screen look' : 'Stream overlay look'}
                      </span>
                      <select
                        value={state.themes[output].id}
                        disabled={!canOperate || !isLive}
                        onChange={(e) => void command({ type: 'set_theme', output, themeId: e.target.value })}
                        className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm disabled:bg-slate-50"
                      >
                        {themes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <Link to="/service-studio/library?tab=themes" className="inline-block text-xs text-indigo-700 hover:underline">
                    Make your own look →
                  </Link>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Listening */}
        <div className="space-y-4 lg:col-span-4">
          <Card>
            <CardHeader className="flex items-center justify-between px-4 py-3">
              <CardTitle className="text-base">Listening</CardTitle>
              {listening.listening ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CircleDot className="h-3.5 w-3.5 animate-pulse" /> Listening on this device
                </span>
              ) : operator.sourceLabel ? (
                <span className="text-xs text-slate-500">{operator.sourceLabel}</span>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3 p-4">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Where the sermon is heard</span>
                <select
                  value={session.transcriptSource}
                  disabled={!canOperate || listening.listening}
                  onChange={(e) => update.mutate({ transcriptSource: e.target.value as TranscriptSource })}
                  className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm"
                >
                  <option value="BROWSER_SPEECH">This device’s microphone (free)</option>
                  <option value="LIVE_TRANSLATION">Live Translation (already running)</option>
                  <option value="NONE">Not listening — I’ll show passages myself</option>
                </select>
              </label>

              {session.transcriptSource === 'LIVE_TRANSLATION' && (
                <p className="rounded-lg bg-sky-50 p-3 text-xs text-sky-900">
                  Scripture is picked up from the sermon Live Translation is already hearing — nothing extra to start here, and no
                  second audio stream. It needs Live Translation running with at least one listener.
                </p>
              )}

              {session.transcriptSource === 'BROWSER_SPEECH' && canOperate && (
                <>
                  {!speechOk && (
                    <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                      This browser cannot listen. Open this page in Chrome or Edge on a laptop, or choose another option above.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <select
                      value={speechLang}
                      disabled={listening.listening}
                      onChange={(e) => setSpeechLang(e.target.value)}
                      className="h-10 flex-1 rounded-md border border-slate-300 px-2 text-sm"
                      aria-label="Accent"
                    >
                      {SPEECH_LANGS.map((l) => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    {listening.listening ? (
                      <Button variant="outline" onClick={listening.stop} leftIcon={<MicOff className="h-4 w-4" />}>
                        Stop
                      </Button>
                    ) : (
                      <Button
                        onClick={() => void listening.start(speechLang)}
                        disabled={!isLive || !speechOk}
                        isLoading={listening.starting}
                        leftIcon={<Mic className="h-4 w-4" />}
                      >
                        Start listening
                      </Button>
                    )}
                  </div>
                  {listening.conflict && (
                    <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                      <p>{listening.conflict}</p>
                      <div className="mt-2 flex gap-2">
                        <Button size="sm" onClick={() => void listening.start(speechLang, true)}>
                          Listen here instead
                        </Button>
                        <Button size="sm" variant="ghost" onClick={listening.clearConflict}>
                          Leave it
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {isLive && canOperate && session.transcriptSource !== 'NONE' && (
                <button
                  type="button"
                  onClick={() => void command({ type: 'listening', on: !(state?.listening ?? true) })}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900"
                  title="Use during worship or a break: the sermon is ignored until you resume"
                >
                  {state?.listening === false ? <EarOff className="h-3.5 w-3.5 text-amber-600" /> : <Ear className="h-3.5 w-3.5" />}
                  {state?.listening === false ? 'Paused — tap to resume listening' : 'Pause listening (worship, breaks)'}
                </button>
              )}

              {(listening.hearing || listening.lastHeard) && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  <span className="mb-1 block font-semibold uppercase tracking-wide text-slate-400">Heard</span>
                  <span>{listening.lastHeard}</span> <span className="text-slate-400">{listening.hearing}</span>
                </div>
              )}

              {canOperate && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitTyped();
                  }}
                >
                  <input
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    disabled={!isLive}
                    placeholder="Try it: type what a pastor would say"
                    className="h-9 flex-1 rounded-md border border-slate-300 px-3 text-sm disabled:bg-slate-50"
                  />
                  <Button type="submit" size="sm" variant="secondary" disabled={!isLive || !typed.trim()}>
                    Send
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-base">What it found</CardTitle>
            </CardHeader>
            <CardContent className="max-h-[28rem] overflow-y-auto px-4 py-1">
              <DetectionFeed
                detections={detections}
                canOperate={canOperate && isLive}
                onApprove={(id) => void command({ type: 'approve_detection', detectionId: id })}
                onDismiss={(id) => void command({ type: 'dismiss_detection', detectionId: id })}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Screens */}
      <Modal isOpen={showScreens} onClose={() => setShowScreens(false)} title="Screens" size="lg">
        <ScreenLinks
          session={session}
          outputs={outputs}
          churchSlug={overview.church.slug}
          memberFeed={overview.settings.memberFeed}
          canOperate={canOperate}
          onRotate={() => rotate.mutate()}
        />
        {!isLive && <p className="mt-3 text-xs text-slate-500">Screens stay blank until you start the service.</p>}
      </Modal>

      {/* Options */}
      <Modal isOpen={showSettings} onClose={() => setShowSettings(false)} title="Options for this service" size="lg">
        <div className="space-y-5 text-sm">
          <label className="block">
            <span className="mb-1 block font-medium text-slate-800">Service name</span>
            <input
              defaultValue={session.title}
              disabled={!canOperate}
              onBlur={(e) => e.target.value.trim() && e.target.value !== session.title && update.mutate({ title: e.target.value })}
              className="h-10 w-full rounded-md border border-slate-300 px-3"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium text-slate-800">When the pastor names only a chapter (“John chapter three”)</span>
            <select
              value={settings.chapterPolicy}
              disabled={!canOperate}
              onChange={(e) => patchSettings({ chapterPolicy: e.target.value as SessionSettings['chapterPolicy'] })}
              className="h-10 w-full rounded-md border border-slate-300 px-2"
            >
              <option value="context_only">Wait for a verse number — show nothing yet</option>
              <option value="first_verse">Show verse 1 of that chapter</option>
            </select>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-medium text-slate-800">Keep each passage on screen at least</span>
              <select
                value={String(settings.minDwellMs)}
                disabled={!canOperate}
                onChange={(e) => patchSettings({ minDwellMs: Number(e.target.value) })}
                className="h-10 w-full rounded-md border border-slate-300 px-2"
              >
                <option value="0">No minimum</option>
                <option value="1500">1.5 seconds</option>
                <option value="2500">2.5 seconds</option>
                <option value="4000">4 seconds</option>
              </select>
              <span className="mt-1 block text-xs text-slate-500">Stops a quick run of references flashing past. Corrections are never delayed.</span>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-800">Take a passage down after</span>
              <select
                value={String(settings.displayTimeoutSec)}
                disabled={!canOperate}
                onChange={(e) => patchSettings({ displayTimeoutSec: Number(e.target.value) })}
                className="h-10 w-full rounded-md border border-slate-300 px-2"
              >
                <option value="0">Leave it until the next one</option>
                <option value="30">30 seconds</option>
                <option value="60">1 minute</option>
                <option value="120">2 minutes</option>
                <option value="300">5 minutes</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-800">Text per page</span>
              <select
                value={String(settings.maxCharsPerSlide)}
                disabled={!canOperate}
                onChange={(e) => patchSettings({ maxCharsPerSlide: Number(e.target.value) })}
                className="h-10 w-full rounded-md border border-slate-300 px-2"
              >
                <option value="160">Less — larger text, more pages</option>
                <option value="240">Standard</option>
                <option value="360">More — smaller text, fewer pages</option>
              </select>
              <span className="mt-1 block text-xs text-slate-500">Long passages are split into pages; nothing is ever cut off.</span>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-800">Delay the stream overlay by</span>
              <select
                value={String(settings.overlayDelayMs)}
                disabled={!canOperate}
                onChange={(e) => patchSettings({ overlayDelayMs: Number(e.target.value) })}
                className="h-10 w-full rounded-md border border-slate-300 px-2"
              >
                <option value="0">No delay</option>
                <option value="500">0.5 seconds</option>
                <option value="1000">1 second</option>
                <option value="2000">2 seconds</option>
                <option value="4000">4 seconds</option>
              </select>
              <span className="mt-1 block text-xs text-slate-500">Only the livestream overlay waits; the church screen stays instant.</span>
            </label>
          </div>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.voiceCommands}
              disabled={!canOperate}
              onChange={(e) => patchSettings({ voiceCommands: e.target.checked })}
            />
            <span>
              <span className="font-medium text-slate-800">Obey spoken instructions</span>
              <span className="block text-xs text-slate-500">“Leave that on the screen”, “take that off the screen”, “next page”.</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.quotationSuggestions}
              disabled={!canOperate}
              onChange={(e) => patchSettings({ quotationSuggestions: e.target.checked })}
            />
            <span>
              <span className="font-medium text-slate-800">Suggest verses the pastor quotes without naming</span>
              <span className="block text-xs text-slate-500">These are only ever suggestions for you to approve — never shown by themselves.</span>
            </span>
          </label>
        </div>
      </Modal>

      <Modal
        isOpen={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title="End this service?"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmEnd(false)}>
              Keep going
            </Button>
            <Button variant="danger" onClick={() => end.mutate(session.id)} isLoading={end.isPending}>
              End service
            </Button>
          </div>
        }
      >
        <p className="text-sm text-slate-600">The screens go blank and listening stops. You can set up a new service afterwards.</p>
      </Modal>
    </div>
  );
}
