/**
 * Listening: takes the session's single source lease, then feeds final
 * speech segments to the server. Started only by an explicit click, never
 * on page load.
 *
 * Cleanup is the point of this hook. Stopping, losing the lease, ending the
 * service, navigating away or closing the tab all release the microphone,
 * the heartbeat timer and the lease. If the tab dies without cleanup the
 * server-side lease simply expires.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, studioApi } from '../api/serviceStudio.api';
import { SpeechSource } from './speechSource';

const HEARTBEAT_MS = 15_000;

interface Args {
  sessionId: string | null;
  sendSegment: (leaseId: string, segmentId: string, text: string) => void;
  sendHeartbeat: (leaseId: string) => void;
  onLeaseLost: (handler: (() => void) | null) => void;
  onMessage: (message: string, kind: 'error' | 'info') => void;
}

export function useListening({ sessionId, sendSegment, sendHeartbeat, onLeaseLost, onMessage }: Args) {
  const [listening, setListening] = useState(false);
  const [starting, setStarting] = useState(false);
  const [hearing, setHearing] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [conflict, setConflict] = useState<string | null>(null);

  const leaseRef = useRef<string | null>(null);
  const sourceRef = useRef<SpeechSource | null>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  const messageRef = useRef(onMessage);
  messageRef.current = onMessage;

  const teardown = useCallback((release: boolean) => {
    sourceRef.current?.stop();
    sourceRef.current = null;
    if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    heartbeatRef.current = null;
    const leaseId = leaseRef.current;
    leaseRef.current = null;
    if (release && leaseId && sessionRef.current) {
      void studioApi.releaseSource(sessionRef.current, leaseId).catch(() => undefined);
    }
    setListening(false);
    setHearing('');
  }, []);

  const start = useCallback(
    async (lang: string, takeover = false) => {
      if (!sessionId || leaseRef.current) return;
      setStarting(true);
      setConflict(null);
      try {
        const label = `${navigator.platform || 'Browser'} microphone`;
        const lease = await studioApi.claimSource(sessionId, label, takeover);
        leaseRef.current = lease.leaseId;
        const source = new SpeechSource(lang, {
          onFinal: (segmentId, text) => {
            setLastHeard(text);
            if (leaseRef.current) sendSegment(leaseRef.current, segmentId, text);
          },
          onInterim: setHearing,
          onStopped: (reason) => {
            teardown(true);
            messageRef.current(reason, 'error');
          },
        });
        sourceRef.current = source;
        source.start();
        heartbeatRef.current = setInterval(() => {
          if (leaseRef.current) sendHeartbeat(leaseRef.current);
        }, HEARTBEAT_MS);
        setListening(true);
      } catch (err) {
        const message = errorMessage(err);
        // Another device already owns the source: offer an explicit takeover.
        if (/already listening/i.test(message)) setConflict(message);
        else messageRef.current(message, 'error');
      } finally {
        setStarting(false);
      }
    },
    [sessionId, sendSegment, sendHeartbeat, teardown]
  );

  const stop = useCallback(() => teardown(true), [teardown]);

  /** Typed text goes through the same path as speech (replay, rehearsal, a noisy room). */
  const sendTyped = useCallback(
    async (text: string): Promise<boolean> => {
      if (!sessionId || !text.trim()) return false;
      try {
        let leaseId = leaseRef.current;
        let temporary = false;
        if (!leaseId) {
          leaseId = (await studioApi.claimSource(sessionId, 'Typed text', false)).leaseId;
          temporary = true;
        }
        await studioApi.sendSegment(sessionId, leaseId, `typed-${Date.now().toString(36)}`, text.trim());
        setLastHeard(text.trim());
        if (temporary) await studioApi.releaseSource(sessionId, leaseId).catch(() => undefined);
        return true;
      } catch (err) {
        messageRef.current(errorMessage(err), 'error');
        return false;
      }
    },
    [sessionId]
  );

  // Another device took over, or the lease lapsed: stop capturing immediately.
  useEffect(() => {
    onLeaseLost(() => {
      if (!leaseRef.current) return;
      teardown(false);
      messageRef.current('Another device took over listening for this service.', 'info');
    });
    return () => onLeaseLost(null);
  }, [onLeaseLost, teardown]);

  // Leaving the page or switching service releases everything.
  useEffect(() => () => teardown(true), [sessionId, teardown]);

  return { listening, starting, hearing, lastHeard, conflict, start, stop, sendTyped, clearConflict: () => setConflict(null) };
}
