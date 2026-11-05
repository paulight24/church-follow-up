import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { useToast } from '@/components/ui/Toast';
import {
  loadModels,
  areModelsLoaded,
  detectFaces,
  averageDescriptors,
  computeQuality,
} from '@/features/attendance/lib/faceEngine';
import { biometricsApi } from '@/features/attendance/api/biometrics.api';

interface BiometricEnrollmentPanelProps {
  memberId: string;
  memberName: string;
}

type PanelState = 'idle' | 'loading_models' | 'requesting_camera' | 'capturing' | 'processing' | 'error';

const CAPTURE_FRAMES = 5;
const CAPTURE_INTERVAL_MS = 500;

export function BiometricEnrollmentPanel({ memberId, memberName }: BiometricEnrollmentPanelProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [panelState, setPanelState] = useState<PanelState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [captureProgress, setCaptureProgress] = useState(0);
  const [consentChecked, setConsentChecked] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const capturedDescriptorsRef = useRef<Float32Array[]>([]);

  // ── Enrollment status ──────────────────────────────────────────────────
  const { data: statusData, refetch: refetchStatus } = useQuery({
    queryKey: ['biometrics-status', memberId],
    queryFn: () => biometricsApi.getStatus(memberId),
    select: (res) => (res.data as unknown as { data: { enrolled: boolean; enrolledAt?: string; enrollmentId?: string } }).data,
  });

  // ── Mutations ──────────────────────────────────────────────────────────
  const enrollMutation = useMutation({
    mutationFn: (descriptor: number[]) =>
      biometricsApi.enroll({
        memberId,
        descriptor,
        consentAcknowledged: true,
        enrollmentMethod: 'ADMIN',
      }),
    onSuccess: () => {
      toast({ title: 'Face enrolled', description: `${memberName} is now enrolled for facial recognition.`, variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['biometrics-status', memberId] });
      queryClient.invalidateQueries({ queryKey: ['biometrics-descriptors'] });
      refetchStatus();
      stopCamera();
      setPanelState('idle');
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Enrollment failed';
      setErrorMessage(msg);
      setPanelState('error');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: () => biometricsApi.revoke(memberId),
    onSuccess: () => {
      toast({ title: 'Enrollment revoked', description: `${memberName}'s face data has been deleted.`, variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['biometrics-status', memberId] });
      queryClient.invalidateQueries({ queryKey: ['biometrics-descriptors'] });
      refetchStatus();
    },
    onError: () => {
      toast({ title: 'Revocation failed', variant: 'error' });
    },
  });

  // ── Camera helpers ─────────────────────────────────────────────────────
  const stopCamera = useCallback(() => {
    if (captureTimerRef.current) {
      clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    capturedDescriptorsRef.current = [];
    setCaptureProgress(0);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  // ── Enrollment flow ────────────────────────────────────────────────────
  const startEnrollment = useCallback(async () => {
    if (!consentChecked) {
      toast({ title: 'Consent required', description: 'Please confirm biometric consent before enrolling.', variant: 'error' });
      return;
    }

    setErrorMessage(null);
    capturedDescriptorsRef.current = [];
    setCaptureProgress(0);

    // Load models
    if (!areModelsLoaded()) {
      setPanelState('loading_models');
      try {
        await loadModels();
      } catch {
        setErrorMessage('Failed to load face recognition models.');
        setPanelState('error');
        return;
      }
    }

    // Open camera
    setPanelState('requesting_camera');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      const e = err as DOMException;
      setErrorMessage(e.name === 'NotAllowedError' ? 'Camera permission denied.' : `Camera error: ${e.message}`);
      setPanelState('error');
      return;
    }

    setPanelState('capturing');

    // Capture CAPTURE_FRAMES frames
    let framesCaptured = 0;
    captureTimerRef.current = setInterval(async () => {
      const video = videoRef.current;
      if (!video || video.paused || video.readyState < 2) return;

      const faces = await detectFaces(video);
      if (faces.length === 0) return; // no face in frame — wait
      if (faces.length > 1) return; // multiple faces — ambiguous

      const face = faces[0];
      const quality = computeQuality(face);
      if (quality < 0.3) return; // too blurry / small

      capturedDescriptorsRef.current.push(face.descriptor);
      framesCaptured++;
      setCaptureProgress(framesCaptured);

      if (framesCaptured >= CAPTURE_FRAMES) {
        clearInterval(captureTimerRef.current!);
        captureTimerRef.current = null;

        // Average all captures and submit
        setPanelState('processing');
        stopCamera();

        const averaged = averageDescriptors(capturedDescriptorsRef.current);
        enrollMutation.mutate(Array.from(averaged));
      }
    }, CAPTURE_INTERVAL_MS);
  }, [consentChecked, enrollMutation, stopCamera, toast]);

  const isCapturing = panelState === 'capturing';
  const isBusy = ['loading_models', 'requesting_camera', 'capturing', 'processing'].includes(panelState);
  const enrolled = statusData?.enrolled ?? false;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <ShieldCheck className="h-4 w-4 text-indigo-600" />
          Facial Recognition Enrollment
          <span className="ml-auto">
            <Badge variant={enrolled ? 'success' : 'gray'} dot size="sm">
              {enrolled ? 'Enrolled' : 'Not enrolled'}
            </Badge>
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {errorMessage && (
          <Alert variant="error" title="Error">
            {errorMessage}
          </Alert>
        )}

        {enrolled ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-lg border border-green-100 bg-green-50 p-3 text-sm text-green-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {memberName} is enrolled for facial recognition attendance.
                {statusData?.enrolledAt && (
                  <span className="ml-1 text-green-700">
                    Enrolled {new Date(statusData.enrolledAt).toLocaleDateString()}.
                  </span>
                )}
              </span>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => startEnrollment()}
                disabled={isBusy || !consentChecked}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Re-enroll
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50"
                onClick={() => revokeMutation.mutate()}
                isLoading={revokeMutation.isPending}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Revoke
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* Consent checkbox */}
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                disabled={isBusy}
              />
              <span className="text-sm text-slate-700">
                I confirm that <strong>{memberName}</strong> has given explicit consent to enroll
                their biometric data for attendance tracking, and that this data will be stored
                securely and used only for this purpose.
              </span>
            </label>

            {/* Video preview (only during capture) */}
            {isCapturing && (
              <div className="relative overflow-hidden rounded-lg bg-slate-900">
                <video ref={videoRef} className="w-full" playsInline muted />
                <div className="absolute bottom-2 left-2 right-2 rounded bg-black/60 px-2 py-1 text-xs text-white">
                  Capturing frame {captureProgress} of {CAPTURE_FRAMES}… look straight at the camera
                </div>
              </div>
            )}

            {/* Hidden video for non-capturing states */}
            {!isCapturing && <video ref={videoRef} className="hidden" playsInline muted />}

            {/* Progress bar */}
            {isCapturing && (
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-indigo-600 transition-all"
                  style={{ width: `${(captureProgress / CAPTURE_FRAMES) * 100}%` }}
                />
              </div>
            )}

            <Button
              onClick={startEnrollment}
              disabled={!consentChecked || isBusy}
              isLoading={isBusy}
              className="w-full"
            >
              {panelState === 'processing' ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Processing…
                </>
              ) : panelState === 'capturing' ? (
                <>
                  <Camera className="mr-1.5 h-4 w-4" />
                  Capturing…
                </>
              ) : (
                <>
                  <UserCheck className="mr-1.5 h-4 w-4" />
                  Enroll Face
                </>
              )}
            </Button>

            {isBusy && panelState === 'capturing' && (
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => { stopCamera(); setPanelState('idle'); }}
              >
                <CameraOff className="mr-1.5 h-3.5 w-3.5" />
                Cancel
              </Button>
            )}
          </>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-500">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <p>
            Biometric data is AES-256 encrypted at rest. Processing happens locally in the browser;
            no images or video are transmitted.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
