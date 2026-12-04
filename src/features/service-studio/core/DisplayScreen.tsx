/**
 * The congregation-facing screen: projector / TV, or a transparent overlay
 * for OBS and other compositors (?output=overlay).
 *
 * Deliberately tiny. It loads the display shell, the current slide and its
 * theme, and one read-only connection — no admin navigation, no microphone,
 * no recognition, no auth session. Nothing diagnostic is ever drawn here:
 * a problem shows as the last good slide (or nothing), never as an error.
 */
import { useCallback, useEffect, useState } from 'react';
import { SlideView } from './SlideView';
import type { DisplayState } from './contracts';
import { useDisplayFeed } from './useDisplayFeed';
import { apiOrigin } from './origin';

export function DisplayScreen({ token, output }: { token: string | undefined; output: 'projector' | 'overlay' }) {

  const delayMs = useCallback(
    (next: DisplayState) => (output === 'overlay' ? next.outputDelayMs?.overlay ?? 0 : 0),
    [output]
  );
  const { state, acknowledge } = useDisplayFeed({ token, output, delayMs });
  const [expired, setExpired] = useState(false);

  // OBS composites this page over the camera, so the page itself must be clear.
  useEffect(() => {
    const html = document.documentElement;
    const previous = { html: html.style.background, body: document.body.style.background, overflow: document.body.style.overflow };
    html.style.background = output === 'overlay' ? 'transparent' : '#000';
    document.body.style.background = output === 'overlay' ? 'transparent' : '#000';
    document.body.style.overflow = 'hidden';
    document.title = output === 'overlay' ? 'Stream overlay' : 'Church screen';
    return () => {
      html.style.background = previous.html;
      document.body.style.background = previous.body;
      document.body.style.overflow = previous.overflow;
    };
  }, [output]);

  // A configured display timeout clears the passage locally, on the server's clock.
  const expiresAt = state?.live?.expiresAtMs ?? null;
  useEffect(() => {
    setExpired(false);
    if (!expiresAt || !state) return;
    // Both numbers are on the server's clock, so this device's clock is irrelevant.
    const remaining = expiresAt - state.serverTimeMs;
    if (remaining <= 0) {
      setExpired(true);
      return;
    }
    const timer = setTimeout(() => setExpired(true), remaining);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt, state?.version]);

  const version = state?.version;
  const onRendered = useCallback(() => {
    if (version !== undefined) acknowledge(version);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  if (!state) {
    // Not live: an empty screen. Black for a projector, clear for an overlay.
    return <div style={{ position: 'fixed', inset: 0, background: output === 'overlay' ? 'transparent' : '#000' }} />;
  }

  const theme = output === 'overlay' ? state.themes.overlay : state.themes.projector;
  return (
    <div style={{ position: 'fixed', inset: 0, cursor: 'none' }}>
      <SlideView content={expired ? null : state.live} theme={theme} assetOrigin={apiOrigin()} onRendered={onRendered} />
    </div>
  );
}
