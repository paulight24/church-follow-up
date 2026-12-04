/**
 * Read-only display feed for the projector, the stream overlay and the
 * member page: one WebSocket, a snapshot on every (re)connect, then ordered
 * updates. A frame is applied only if its version is newer than the one on
 * screen, so a late or duplicated frame can never roll the display back.
 *
 * Reconnects are bounded-backoff, not a polling loop: nothing is fetched
 * while the socket is healthy. Everything is released on unmount.
 */
import { useEffect, useRef, useState } from 'react';
import type { DisplayState, OutputKind } from './contracts';
import { DISPLAY_SCHEMA_VERSION } from './contracts';
import { wsOrigin } from './origin';

export type FeedStatus = 'connecting' | 'live' | 'waiting' | 'ended' | 'reconnecting';

interface Options {
  /** token for projector/overlay, slug for the member page. */
  token?: string;
  slug?: string;
  output: OutputKind;
  /** Hold each frame this long before drawing it (overlay camera sync). */
  delayMs?: (state: DisplayState) => number;
}

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];
/** A screen link that is simply not live yet is retried slowly. */
const WAITING_RETRY_MS = 15_000;

export function useDisplayFeed({ token, slug, output, delayMs }: Options) {
  const [state, setState] = useState<DisplayState | null>(null);
  const [status, setStatus] = useState<FeedStatus>('connecting');
  const versionRef = useRef(-1);
  const socketRef = useRef<WebSocket | null>(null);
  const delayRef = useRef(delayMs);
  delayRef.current = delayMs;

  useEffect(() => {
    if (!token && !slug) return;
    let closed = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<ReturnType<typeof setTimeout>>();

    const apply = (next: DisplayState) => {
      // An unknown schema version: keep the last good frame rather than guess.
      if (next.schemaVersion > DISPLAY_SCHEMA_VERSION) return;
      if (next.version <= versionRef.current) return;
      versionRef.current = next.version;
      setState(next);
    };

    const connect = () => {
      if (closed) return;
      const query = token ? `token=${encodeURIComponent(token)}&output=${output}` : `slug=${encodeURIComponent(slug ?? '')}`;
      const ws = new WebSocket(`${wsOrigin()}/ws/studio/display?${query}`);
      socketRef.current = ws;
      let outcome: FeedStatus | null = null;

      ws.onopen = () => {
        attempt = 0;
      };
      ws.onmessage = (event) => {
        let msg: { type?: string; state?: DisplayState };
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (msg.type === 'state' && msg.state) {
          setStatus('live');
          const next = msg.state;
          const wait = delayRef.current?.(next) ?? 0;
          if (wait > 0) {
            const timer = setTimeout(() => {
              pending.delete(timer);
              apply(next);
            }, wait);
            pending.add(timer);
          } else {
            apply(next);
          }
        } else if (msg.type === 'waiting') {
          outcome = 'waiting';
        } else if (msg.type === 'ended') {
          outcome = 'ended';
        }
      };
      ws.onclose = () => {
        if (closed) return;
        socketRef.current = null;
        if (outcome === 'ended' || outcome === 'waiting') {
          // Not live (yet, or any more): show nothing and check back slowly.
          versionRef.current = -1;
          setState(null);
          setStatus(outcome);
          retryTimer = setTimeout(connect, WAITING_RETRY_MS);
          return;
        }
        // A dropped connection keeps the last approved frame on screen.
        setStatus('reconnecting');
        retryTimer = setTimeout(connect, BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]);
      };
      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      for (const timer of pending) clearTimeout(timer);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [token, slug, output]);

  /** Tell the server this screen actually drew a version (output health). */
  const acknowledge = (version: number) => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'rendered', version }));
  };

  return { state, status, acknowledge };
}
