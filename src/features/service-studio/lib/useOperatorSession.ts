/**
 * Everything the operator console and the phone remote need for one
 * session: the session itself, the live display state, the private
 * detection feed, output health, and commands.
 *
 * State arrives over one socket (snapshot on connect, then ordered
 * updates); commands go over REST and return the new state, so a control
 * still works while the socket is reconnecting. Nothing here starts a
 * microphone — listening is a separate, explicit step (useListening).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DisplayState } from '../core/contracts';
import { errorMessage, studioApi } from '../api/serviceStudio.api';
import type { OutputHealth, StudioCommand, StudioDetection, StudioSession } from '../api/serviceStudio.api';
import { wsOrigin } from './origin';

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];
const MAX_DETECTIONS = 40;

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export function useOperatorSession(session: StudioSession | null | undefined, onError: (message: string) => void) {
  const queryClient = useQueryClient();
  const sessionId = session?.id ?? null;
  const live = session?.status === 'LIVE';

  const [state, setState] = useState<DisplayState | null>(session?.state ?? null);
  const [detections, setDetections] = useState<StudioDetection[]>([]);
  const [outputs, setOutputs] = useState<OutputHealth[]>([]);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('closed');
  const [sourceLabel, setSourceLabel] = useState<string | null>(session?.source.label ?? null);
  const [busy, setBusy] = useState(false);

  const versionRef = useRef(-1);
  const socketRef = useRef<WebSocket | null>(null);
  const leaseLostRef = useRef<(() => void) | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const applyState = useCallback((next: DisplayState) => {
    if (next.version < versionRef.current) return;
    versionRef.current = next.version;
    setState(next);
  }, []);

  // Adopt the session's own state when it is (re)loaded over REST.
  useEffect(() => {
    if (session?.state) applyState(session.state);
    setSourceLabel(session?.source.label ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, session?.state.version, session?.source.label]);

  useEffect(() => {
    versionRef.current = -1;
    setDetections([]);
    setOutputs([]);
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !live) {
      setSocketStatus('closed');
      return;
    }
    let closed = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      if (closed) return;
      setSocketStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      let ticket: string;
      try {
        ticket = (await studioApi.wsTicket(sessionId)).ticket;
      } catch {
        if (!closed) retry = setTimeout(connect, BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]);
        return;
      }
      if (closed) return;
      const ws = new WebSocket(`${wsOrigin()}/ws/studio/operate?ticket=${encodeURIComponent(ticket)}`);
      socketRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        setSocketStatus('open');
      };
      ws.onmessage = (event) => {
        let msg: Record<string, any>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        switch (msg.type) {
          case 'state':
            applyState(msg.state as DisplayState);
            break;
          case 'detections':
            setDetections((prev) => {
              // Merge by id (an update replaces its earlier version), newest first, bounded.
              const byId = new Map(prev.map((d) => [d.id, d]));
              for (const d of msg.detections as StudioDetection[]) byId.set(d.id, d);
              return [...byId.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, MAX_DETECTIONS);
            });
            break;
          case 'outputs':
            setOutputs(msg.outputs as OutputHealth[]);
            break;
          case 'source':
            setSourceLabel(msg.owned ? (msg.label as string) : null);
            break;
          case 'lease-lost':
            leaseLostRef.current?.();
            break;
          case 'ended':
            void queryClient.invalidateQueries({ queryKey: ['service-studio', 'session'] });
            break;
          case 'error':
            if (typeof msg.message === 'string') onErrorRef.current(msg.message);
            break;
        }
      };
      ws.onclose = () => {
        socketRef.current = null;
        if (closed) return;
        setSocketStatus('reconnecting');
        retry = setTimeout(connect, BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]);
      };
      ws.onerror = () => ws.close();
    };

    void connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      socketRef.current?.close();
      socketRef.current = null;
      setSocketStatus('closed');
    };
  }, [sessionId, live, applyState, queryClient]);

  const command = useCallback(
    async (cmd: StudioCommand): Promise<boolean> => {
      if (!sessionId) return false;
      setBusy(true);
      try {
        const updated = await studioApi.command(sessionId, cmd);
        applyState(updated.state);
        queryClient.setQueryData(['service-studio', 'session'], updated);
        return true;
      } catch (err) {
        onErrorRef.current(errorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [sessionId, applyState, queryClient]
  );

  /** Send a final transcript segment: socket when open, REST otherwise. */
  const sendSegment = useCallback(
    (leaseId: string, segmentId: string, text: string) => {
      if (!sessionId) return;
      const ws = socketRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'segment', leaseId, segmentId, revision: 1, text }));
        return;
      }
      void studioApi.sendSegment(sessionId, leaseId, segmentId, text).catch((err) => {
        const message = errorMessage(err, '');
        if (message === 'LEASE_LOST') leaseLostRef.current?.();
      });
    },
    [sessionId]
  );

  const sendHeartbeat = useCallback(
    (leaseId: string) => {
      if (!sessionId) return;
      const ws = socketRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'heartbeat', leaseId }));
      } else {
        void studioApi.heartbeatSource(sessionId, leaseId).catch(() => leaseLostRef.current?.());
      }
    },
    [sessionId]
  );

  const onLeaseLost = useCallback((handler: (() => void) | null) => {
    leaseLostRef.current = handler;
  }, []);

  return { state, detections, outputs, socketStatus, sourceLabel, busy, command, sendSegment, sendHeartbeat, onLeaseLost };
}
