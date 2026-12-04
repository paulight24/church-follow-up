import { useState } from 'react';
import { Copy, ExternalLink, MonitorPlay, RefreshCw, Smartphone, Tv, Users } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { OutputHealth, StudioSession } from '../api/serviceStudio.api';

function OutputDot({ health }: { health?: OutputHealth }) {
  const connected = (health?.connections ?? 0) > 0;
  const drew = health?.lastRenderedVersion != null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
      <span className={`h-2 w-2 rounded-full ${connected ? (drew ? 'bg-emerald-500' : 'bg-amber-400') : 'bg-slate-300'}`} />
      {connected ? (drew ? `Showing (${health!.connections})` : 'Connected, not drawn yet') : 'Not open'}
    </span>
  );
}

/**
 * The read-only screen links. Each carries only the session's display
 * token — never the operator's login — so it is safe to paste into OBS.
 */
export function ScreenLinks({
  session,
  outputs,
  churchSlug,
  memberFeed,
  canOperate,
  onRotate,
}: {
  session: StudioSession;
  outputs: OutputHealth[];
  churchSlug: string;
  memberFeed: boolean;
  canOperate: boolean;
  onRotate: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = window.location.origin;
  const projector = `${origin}/display/${session.displayToken}`;
  const overlay = `${projector}?output=overlay`;
  const follow = `${origin}/follow/${churchSlug}`;
  const health = (kind: string) => outputs.find((o) => o.output === kind);

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      window.prompt('Copy this link', value);
    }
  };

  const Row = ({ icon: Icon, title, hint, url, keyName, kind }: { icon: typeof Tv; title: string; hint: string; url: string; keyName: string; kind: string }) => (
    <div className="flex flex-wrap items-center gap-3 py-2.5">
      <Icon className="h-5 w-5 shrink-0 text-slate-400" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-slate-900">{title}</div>
        <div className="text-xs text-slate-500">{hint}</div>
        <OutputDot health={health(kind)} />
      </div>
      <div className="flex gap-1.5">
        <Button variant="outline" size="sm" onClick={() => copy(keyName, url)} leftIcon={<Copy className="h-3.5 w-3.5" />}>
          {copied === keyName ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="outline" size="sm" onClick={() => window.open(url, `studio-${keyName}`, 'noopener')} leftIcon={<ExternalLink className="h-3.5 w-3.5" />}>
          Open
        </Button>
      </div>
    </div>
  );

  return (
    <div className="divide-y divide-slate-100">
      <Row icon={Tv} title="Projector or TV" hint="Open on the computer plugged into the screen, then press F11 for full screen." url={projector} keyName="projector" kind="projector" />
      <Row icon={MonitorPlay} title="Stream overlay (optional)" hint="Add as a Browser Source in OBS, 1920×1080. Only needed if you livestream." url={overlay} keyName="overlay" kind="overlay" />
      {memberFeed && (
        <Row icon={Users} title="Members' phones" hint="Share this link or print it as a QR code. No sign-in needed." url={follow} keyName="follow" kind="follow" />
      )}
      <div className="flex flex-wrap items-center gap-3 py-2.5">
        <Smartphone className="h-5 w-5 shrink-0 text-slate-400" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-slate-900">Phone remote</div>
          <div className="text-xs text-slate-500">Sign in on a phone and open this to control the screen from the pulpit or the booth.</div>
        </div>
        <Button variant="outline" size="sm" onClick={() => copy('remote', `${origin}/service-studio/remote`)} leftIcon={<Copy className="h-3.5 w-3.5" />}>
          {copied === 'remote' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {canOperate && (
        <div className="flex items-center gap-3 pt-3">
          <p className="flex-1 text-xs text-slate-500">If a screen link was shared by mistake, replace it. Screens using the old link go blank until given the new one.</p>
          <Button variant="ghost" size="sm" onClick={onRotate} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
            Replace links
          </Button>
        </div>
      )}
    </div>
  );
}
