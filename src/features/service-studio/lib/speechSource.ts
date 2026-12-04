/**
 * Browser speech source: the operator device's own speech recognition
 * (Chrome/Edge), turned into FINAL transcript segments.
 *
 * Costs the church nothing and opens no provider session on our servers —
 * which is why it is the default listening path. It is one adapter behind
 * the same segment contract as the Live Translation transcript and replay,
 * so a paid or local recogniser can replace it without touching the console.
 *
 * Honest limits: it needs a supported browser and an internet connection,
 * it must stay in the foreground on phones, and the browser decides when a
 * phrase is "final". The tab must stay open; closing it stops listening.
 */
type RecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((event: any) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export function speechRecognitionSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
}

export interface SpeechSourceHandlers {
  onFinal: (segmentId: string, text: string) => void;
  /** Cosmetic only — what is being heard right now. Never parsed. */
  onInterim: (text: string) => void;
  /** The source stopped for good and will not restart by itself. */
  onStopped: (reason: string) => void;
}

/** After this many restarts in a minute something is wrong; stop and say so. */
const MAX_RESTARTS_PER_MINUTE = 20;

export class SpeechSource {
  private recognition: SpeechRecognitionLike | null = null;
  private active = false;
  private runId = `${Date.now().toString(36)}`;
  private sequence = 0;
  private restarts: number[] = [];
  private interimFrame = 0;

  private readonly lang: string;
  private readonly handlers: SpeechSourceHandlers;

  constructor(lang: string, handlers: SpeechSourceHandlers) {
    this.lang = lang;
    this.handlers = handlers;
  }

  start(): void {
    if (this.active) return;
    const w = window as unknown as Record<string, RecognitionCtor | undefined>;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      this.handlers.onStopped('This browser cannot listen. Use Chrome or Edge on a laptop.');
      return;
    }
    this.active = true;
    this.open(Ctor);
  }

  private open(Ctor: RecognitionCtor): void {
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = this.lang;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = String(result[0]?.transcript ?? '').trim();
        if (!text) continue;
        if (result.isFinal) {
          this.handlers.onFinal(`${this.runId}-${this.sequence++}`, text);
        } else {
          interim += `${text} `;
        }
      }
      // Batch the cosmetic update to one per frame.
      if (!this.interimFrame) {
        this.interimFrame = requestAnimationFrame(() => {
          this.interimFrame = 0;
          this.handlers.onInterim(interim.trim());
        });
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.active = false;
        this.handlers.onStopped('Microphone permission was refused. Allow the microphone for this site and try again.');
      } else if (event.error === 'audio-capture') {
        this.active = false;
        this.handlers.onStopped('No microphone was found. Check that the audio feed is plugged in.');
      }
      // 'no-speech', 'network', 'aborted' fall through to onend and restart.
    };

    recognition.onend = () => {
      if (!this.active) return;
      // Browsers end a session after a stretch of silence; carry on.
      const now = Date.now();
      this.restarts = this.restarts.filter((t) => now - t < 60_000);
      if (this.restarts.length >= MAX_RESTARTS_PER_MINUTE) {
        this.active = false;
        this.handlers.onStopped('Listening keeps dropping. Check the internet connection and the microphone.');
        return;
      }
      this.restarts.push(now);
      setTimeout(() => {
        if (this.active) this.open(Ctor);
      }, 250);
    };

    this.recognition = recognition;
    try {
      recognition.start();
    } catch {
      /* already started — onend will reopen */
    }
  }

  /** Releases the microphone. Safe to call more than once. */
  stop(): void {
    this.active = false;
    if (this.interimFrame) cancelAnimationFrame(this.interimFrame);
    this.interimFrame = 0;
    const recognition = this.recognition;
    this.recognition = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      try {
        recognition.abort();
      } catch {
        /* already stopped */
      }
    }
  }
}
