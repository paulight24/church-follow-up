/**
 * The screen entry: projector, stream overlay and member follow-along.
 *
 * A separate, tiny bundle on purpose. It carries the display shell and one
 * read-only connection — no router, no sign-in, no admin navigation, no
 * analytics, no push notifications, no microphone. A projector PC or an OBS
 * browser source loads this and nothing else of the app.
 *
 *   /display/<token>                 church screen
 *   /display/<token>?output=overlay  transparent stream overlay
 *   /follow/<church>                 members' phones
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { DisplayScreen } from './features/service-studio/core/DisplayScreen';
import { FollowScreen } from './features/service-studio/core/FollowScreen';

const [, kind, key] = window.location.pathname.split('/');
const output = new URLSearchParams(window.location.search).get('output') === 'overlay' ? 'overlay' : 'projector';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {kind === 'follow' ? <FollowScreen slug={key} /> : <DisplayScreen token={key} output={output} />}
  </StrictMode>,
);
