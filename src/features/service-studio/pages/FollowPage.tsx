/** Router wrapper for member follow-along — see DisplayPage for why this exists. */
import { useParams } from 'react-router-dom';
import { FollowScreen } from '../core/FollowScreen';

export function FollowPage() {
  const { slug } = useParams<{ slug: string }>();
  return <FollowScreen slug={slug} />;
}
