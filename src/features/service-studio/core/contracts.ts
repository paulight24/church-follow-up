/**
 * Service Studio display contracts — the frontend mirror of
 * backend/src/modules/service-studio/core/contracts.ts.
 *
 * CORE: this folder imports nothing from the ChurchMemberCare shell (no
 * `@/…`), only React. A standalone display app or another host can take it
 * as-is. backend/tests/serviceStudioBoundary.unit.test.ts enforces that.
 */
export const DISPLAY_SCHEMA_VERSION = 1;

export type CueType = 'scripture' | 'song' | 'devotional' | 'announcement' | 'blank';
export type PresentationMode = 'sermon' | 'song' | 'devotional' | 'announcement';
export type AutomationMode = 'REHEARSAL' | 'ASSISTED' | 'AUTOMATIC';
export type OutputKind = 'projector' | 'overlay' | 'follow';

export interface ScriptureRef {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}

export interface Slide {
  label?: string;
  text?: string;
  verses?: Array<{ n: number; text: string }>;
  imageUrl?: string;
}

export interface LiveContent {
  cueId: string | null;
  type: CueType;
  title: string;
  subtitle?: string;
  attribution?: string;
  slides: Slide[];
  slideIndex: number;
  origin: 'auto' | 'manual' | 'cue';
  reference?: ScriptureRef;
  translation?: string;
  publishedAtMs: number;
  expiresAtMs?: number | null;
}

export type ThemeFont = 'sans' | 'serif' | 'rounded' | 'condensed';

export interface ThemeDef {
  schemaVersion: 1;
  id: string;
  name: string;
  layout: 'full' | 'lower-third';
  fontFamily: ThemeFont;
  textColor: string;
  referenceColor: string;
  background:
    | { kind: 'transparent' }
    | { kind: 'solid'; color: string }
    | { kind: 'gradient'; color: string; color2: string; angle: number }
    | { kind: 'image'; imageUrl: string; dim: number };
  box: { color: string; opacity: number };
  align: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'middle' | 'bottom';
  referencePosition: 'top' | 'bottom';
  maxFontVh: number;
  minFontVh: number;
  paddingPct: number;
  textShadow: boolean;
  uppercase: boolean;
  logoUrl: string | null;
}

export interface DisplayState {
  schemaVersion: number;
  version: number;
  generation: number;
  mode: PresentationMode;
  live: LiveContent | null;
  hold: boolean;
  listening: boolean;
  interlude: { content: LiveContent | null; mode: PresentationMode } | null;
  themes: { projector: ThemeDef; overlay: ThemeDef };
  outputDelayMs?: { overlay: number };
  serverTimeMs: number;
}
