import api from '@/config/api';
import type {
  AutomationMode, CueType, DisplayState, OutputKind, PresentationMode, ScriptureRef, ThemeDef,
} from '../core/contracts';

// ── shapes (mirror backend service-studio.types.ts) ──────────────────

export type TranscriptSource = 'NONE' | 'BROWSER_SPEECH' | 'LIVE_TRANSLATION' | 'REPLAY';
export type ContentKind = 'SONG' | 'DEVOTIONAL' | 'ANNOUNCEMENT' | 'THEME';

export interface StudioChurchSettings {
  enabled: boolean;
  defaultTranslation: string;
  memberFeed: boolean;
  monthlyAiUnitsCap: number;
}

export interface SessionSettings {
  chapterPolicy: 'context_only' | 'first_verse';
  minDwellMs: number;
  displayTimeoutSec: number;
  maxCharsPerSlide: number;
  voiceCommands: boolean;
  quotationSuggestions: boolean;
  overlayDelayMs: number;
}

export interface StudioOverview {
  settings: StudioChurchSettings;
  translations: Array<{ id: string; name: string; attribution: string }>;
  presetThemes: ThemeDef[];
  church: { slug: string; name: string; timezone: string };
  usage: { period: string; cap: number; reserved: number; used: number };
  paidInference: { available: boolean };
}

export interface StudioCue {
  id: string;
  position: number;
  type: CueType;
  title: string;
  contentId: string | null;
  payload: Record<string, unknown>;
}

export interface StudioSession {
  id: string;
  title: string;
  serviceDate: string | null;
  status: 'DRAFT' | 'LIVE' | 'ENDED';
  automationMode: AutomationMode;
  bibleTranslation: string;
  transcriptSource: TranscriptSource;
  settings: SessionSettings;
  displayToken: string;
  state: DisplayState;
  cues: StudioCue[];
  source: { owned: boolean; label: string | null; expiresAt: string | null };
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

export interface StudioSessionListItem {
  id: string;
  title: string;
  serviceDate: string | null;
  status: 'DRAFT' | 'LIVE' | 'ENDED';
  automationMode: AutomationMode;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

export interface StudioDetection {
  id: string;
  at: string;
  kind: 'reference' | 'chapter' | 'quotation' | 'command' | 'translation' | 'suppressed' | 'invalid';
  label: string;
  status: 'published' | 'suggested' | 'private' | 'approved' | 'dismissed';
  reason?: string;
  ref?: ScriptureRef;
  via?: string;
  score?: number;
  preview?: string;
}

export interface OutputHealth {
  output: OutputKind;
  connections: number;
  lastRenderedVersion: number | null;
  lastRenderedAt: string | null;
}

export interface StudioContent<T = Record<string, unknown>> {
  id: string;
  kind: ContentKind;
  title: string;
  data: T;
  updatedAt: string;
}

export interface SongSection {
  id: string;
  label: string;
  text: string;
}
export interface SongData {
  author?: string;
  attribution?: string;
  sections: SongSection[];
  arrangement: string[];
  linesPerSlide?: number;
}
export interface DevotionalSection {
  label: string;
  text?: string;
  imageUrls?: string[];
}
export interface DevotionalData {
  date?: string;
  edition?: string;
  language?: string;
  attribution?: string;
  sourceUrl?: string;
  sections: DevotionalSection[];
}
export interface AnnouncementData {
  body?: string;
  imageUrl?: string;
}

export interface CueInput {
  id?: string;
  type: CueType;
  title: string;
  contentId?: string | null;
  payload?: Record<string, unknown>;
}

export type StudioCommand =
  | { type: 'show_cue'; cueId: string; slideIndex?: number }
  | { type: 'show_scripture'; reference: string; translation?: string }
  | { type: 'show_content'; contentId: string }
  | { type: 'approve_detection'; detectionId: string }
  | { type: 'dismiss_detection'; detectionId: string }
  | { type: 'next' | 'prev' | 'next_cue' | 'prev_cue' | 'clear' | 'return' }
  | { type: 'goto_slide'; index: number }
  | { type: 'hold'; on: boolean }
  | { type: 'listening'; on: boolean }
  | { type: 'set_mode'; mode: PresentationMode }
  | { type: 'set_theme'; output: 'projector' | 'overlay'; themeId: string }
  | { type: 'set_translation'; translation: string };

export interface StudioReport {
  title: string;
  automationMode: AutomationMode;
  durationHours: number | null;
  detections: Record<'published' | 'suggested' | 'approved' | 'dismissed' | 'private' | 'invalid' | 'suppressed' | 'flaggedWrong', number>;
  passagesShown: string[];
  interventions: Record<string, number>;
  interventionsPerHour: number | null;
  wrongDisplaysPerHour: number | null;
  renderLatencyMs: { samples: number; p50: number | null; p95: number | null };
}

const base = '/service-studio';
const data = <T,>(p: Promise<{ data: T }>) => p.then((r) => r.data);

export const studioApi = {
  overview: () => data<StudioOverview>(api.get(`${base}/overview`)),
  updateSettings: (patch: Partial<StudioChurchSettings>) => data<StudioChurchSettings>(api.put(`${base}/settings`, patch)),

  passage: (ref: string, translation?: string) =>
    data<{ label: string; verses: Array<{ n: number; text: string }>; translation: { id: string; name: string } }>(
      api.get(`${base}/bible/passage`, { params: { ref, translation } })
    ),
  search: (q: string, translation?: string) =>
    data<{ confident: boolean; matches: Array<{ label: string; score: number; text: string }> }>(
      api.get(`${base}/bible/search`, { params: { q, translation } })
    ),

  listContent: (kind?: ContentKind) => data<StudioContent[]>(api.get(`${base}/content`, { params: { kind } })),
  createContent: (kind: ContentKind, title: string, payload: object) =>
    data<StudioContent>(api.post(`${base}/content`, { kind, title, data: payload })),
  updateContent: (id: string, title: string, payload: object) =>
    data<StudioContent>(api.put(`${base}/content/${id}`, { title, data: payload })),
  archiveContent: (id: string) => api.delete(`${base}/content/${id}`),

  currentSession: () => data<StudioSession | null>(api.get(`${base}/sessions/current`)),
  listSessions: () => data<StudioSessionListItem[]>(api.get(`${base}/sessions`)),
  getSession: (id: string) => data<StudioSession>(api.get(`${base}/sessions/${id}`)),
  createSession: (input: Partial<Pick<StudioSession, 'title' | 'automationMode' | 'bibleTranslation' | 'transcriptSource'>> & { copyCuesFromSessionId?: string }) =>
    data<StudioSession>(api.post(`${base}/sessions`, input)),
  updateSession: (
    id: string,
    patch: Partial<Pick<StudioSession, 'title' | 'automationMode' | 'bibleTranslation' | 'transcriptSource'>> & { settings?: Partial<SessionSettings> }
  ) => data<StudioSession>(api.put(`${base}/sessions/${id}`, patch)),
  replaceCues: (id: string, cues: CueInput[]) => data<StudioSession>(api.put(`${base}/sessions/${id}/cues`, { cues })),
  start: (id: string) => data<StudioSession>(api.post(`${base}/sessions/${id}/start`)),
  end: (id: string) => data<StudioSession>(api.post(`${base}/sessions/${id}/end`)),
  rotateDisplayToken: (id: string) => data<StudioSession>(api.post(`${base}/sessions/${id}/rotate-display-token`)),
  command: (id: string, command: StudioCommand) => data<StudioSession>(api.post(`${base}/sessions/${id}/command`, command)),
  detections: (id: string) => data<{ detections: StudioDetection[]; outputs: OutputHealth[] }>(api.get(`${base}/sessions/${id}/detections`)),
  report: (id: string) => data<StudioReport>(api.get(`${base}/sessions/${id}/report`)),
  wsTicket: (id: string) => data<{ ticket: string }>(api.post(`${base}/sessions/${id}/ws-ticket`)),

  claimSource: (id: string, label: string, takeover = false) =>
    data<{ leaseId: string; expiresAt: string }>(api.post(`${base}/sessions/${id}/source/claim`, { label, takeover })),
  releaseSource: (id: string, leaseId: string) => api.post(`${base}/sessions/${id}/source/release`, { leaseId }),
  heartbeatSource: (id: string, leaseId: string) => api.post(`${base}/sessions/${id}/source/heartbeat`, { leaseId }),
  sendSegment: (id: string, leaseId: string, segmentId: string, text: string, revision = 1) =>
    data<{ detections: StudioDetection[] }>(api.post(`${base}/sessions/${id}/segments`, { leaseId, segmentId, revision, text })),
};

/** Human-readable API error, falling back to something a volunteer can act on. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const e = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
  return e?.response?.data?.error?.message ?? fallback;
}
