/**
 * Router wrapper for the congregation-facing screen. In production the
 * hosting layer serves these paths from the tiny screen.html entry instead
 * (see src/screen-main.tsx); this route keeps them working inside the app
 * shell in development and as a fallback.
 */
import { useParams, useSearchParams } from 'react-router-dom';
import { DisplayScreen } from '../core/DisplayScreen';

export function DisplayPage() {
  const { token } = useParams<{ token: string }>();
  const [params] = useSearchParams();
  return <DisplayScreen token={token} output={params.get('output') === 'overlay' ? 'overlay' : 'projector'} />;
}
