import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  CameraOff,
  ChevronRight,
  CircleDot,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { attendanceApi } from '../api/attendance.api';
import { biometricsApi, type DescriptorRow } from '../api/biometrics.api';
import {
  loadModels,
  areModelsLoaded,
  detectFaces,
  buildMatcher,
  matchFace,
  type EnrolledDescriptor,
  type RecognitionMatch,
} from '../lib/faceEngine';
import type { Service } from '@/types/attendance';

type ScannerState =
  | 'idle'
  | 'loading_models'
  | 'models_ready'
  | 'requesting_camera'
  | 'camera_ready'
  | 'scanning'
  | 'paused'
  | 'error';

interface RecognitionEvent {
  memberId: string;
  memberName: string;
  timestamp: Date;
  confidence: number;
  attendanceSubmitted: boolean;
}

const SCAN_INTERVAL_MS = 800;
const COOLDOWN_MS = 60_000; // don't re-submit same member within 60 s

export function SmartAttendancePage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // ── State ────────────────────────────────────────────────────────────────
  const [scannerState, setScannerState] = useState<ScannerState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [recognitionLog, setRecognitionLog] = useState<RecognitionEvent[]>([]);
  const [pendingCount, setPendingCount] = useState(0);

  // ── Refs ─────────────────────────────────────────────────────────────────
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const matcherRef = useRef<ReturnType<typeof buildMatcher> | null>(null);
  const recentlySubmittedRef = useRef<Map<string, number>>(new Map()); // memberId → timestamp

  // ── Queries ──────────────────────────────────────────────────────────────
  const { data: servicesData } = useQuery({
    queryKey: ['services'],
    queryFn: () => attendanceApi.getServices({ pageSize: 50 }),
    select: (res) => (res.data as unknown as { data: Service[] }).data,
  });

  const { data: descriptorsData, refetch: refetchDescriptors } = useQuery({
    queryKey: ['biometrics-descriptors'],
    queryFn: () => biometricsApi.getDescriptors(),
    enabled: false, // load on demand when scanning starts
    select: (res) => (res.data as unknown as { data: DescriptorRow[] }).data,
  });

  // ── Mutations ─────────────────────────────────────────────────────────────
  const recordAttendanceMutation = useMutation({
    mutationFn: (memberId: string) =>
      attendanceApi.recordAttendance(selectedServiceId, {
        memberId,
        attendanceStatus: 'PRESENT',
        source: 'FACE' as never,
        checkedInAt: new Date().toISOString(),
      }),
    onSuccess: (_res, memberId) => {
      const member = recognitionLog.find((r) => r.memberId === memberId);
      setRecognitionLog((prev) =>
        prev.map((r) =>
          r.memberId === memberId ? { ...r, attendanceSubmitted: true } : r,
        ),
      );
      toast({
        title: 'Attendance recorded',
        description: `${member?.memberName ?? 'Member'} checked in`,
        variant: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['attendance', selectedServiceId] });
    },
    onError: () => {
      setPendingCount((n) => Math.max(0, n - 1));
    },
    onSettled: () => {
      setPendingCount((n) => Math.max(0, n - 1));
    },
  });

  // ── Camera helpers ────────────────────────────────────────────────────────
  const listCameras = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter((d) => d.kind === 'videoinput');
      setCameras(videoDevices);
      if (videoDevices.length > 0 && !selectedCameraId) {
        setSelectedCameraId(videoDevices[0].deviceId);
      }
    } catch {
      // permission not yet granted; will retry after getUserMedia
    }
  }, [selectedCameraId]);

  useEffect(() => {
    listCameras();
  }, [listCameras]);

  const stopCamera = useCallback(() => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    // Clear canvas overlay
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => () => stopCamera(), [stopCamera]);

  // ── Model loading ─────────────────────────────────────────────────────────
  const initModels = useCallback(async () => {
    if (areModelsLoaded()) return;
    setScannerState('loading_models');
    setErrorMessage(null);
    try {
      await loadModels();
      setScannerState('models_ready');
    } catch (err) {
      setErrorMessage('Failed to load face recognition models. Check your internet connection.');
      setScannerState('error');
    }
  }, []);

  // ── Start scanning ────────────────────────────────────────────────────────
  const startScanning = useCallback(async () => {
    if (!selectedServiceId) {
      toast({ title: 'Select a service first', variant: 'error' });
      return;
    }

    setErrorMessage(null);

    // Load models if needed
    if (!areModelsLoaded()) {
      await initModels();
    }

    // Load enrolled descriptors
    setScannerState('loading_models');
    try {
      const { data: descriptorsRes } = await refetchDescriptors();
      const rows = descriptorsRes ?? [];
      if (rows.length === 0) {
        toast({
          title: 'No enrolled members',
          description: 'Enroll at least one member before scanning.',
          variant: 'error',
        });
        setScannerState('models_ready');
        return;
      }
      const enrolled: EnrolledDescriptor[] = rows.map((r) => ({
        memberId: r.memberId,
        enrollmentId: r.enrollmentId,
        memberName: r.memberName,
        descriptor: new Float32Array(r.descriptor),
      }));
      matcherRef.current = buildMatcher(enrolled);
    } catch {
      setErrorMessage('Failed to load enrolled members. Are you connected?');
      setScannerState('error');
      return;
    }

    // Open camera
    setScannerState('requesting_camera');
    try {
      const constraints: MediaStreamConstraints = {
        video: selectedCameraId
          ? { deviceId: { exact: selectedCameraId } }
          : { facingMode: 'user' },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      // Now we have permission — re-enumerate cameras with real labels
      await listCameras();
      setScannerState('camera_ready');
    } catch (err) {
      const e = err as DOMException;
      if (e.name === 'NotAllowedError') {
        setErrorMessage('Camera permission denied. Allow camera access in your browser.');
      } else if (e.name === 'NotFoundError') {
        setErrorMessage('No camera found. Connect a webcam and try again.');
      } else {
        setErrorMessage(`Camera error: ${e.message}`);
      }
      setScannerState('error');
      return;
    }

    setScannerState('scanning');

    // ── Scan loop ────────────────────────────────────────────────────────
    scanIntervalRef.current = setInterval(async () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const matcher = matcherRef.current;
      if (!video || !canvas || !matcher || video.paused || video.readyState < 2) return;

      // Resize canvas to match video
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      let faces;
      try {
        faces = await detectFaces(video);
      } catch {
        return;
      }

      for (const face of faces) {
        const { box } = face.detection;
        const match: RecognitionMatch | null = matchFace(face.descriptor, matcher);

        // Draw bounding box
        ctx.strokeStyle = match ? '#22c55e' : '#f59e0b';
        ctx.lineWidth = 3;
        ctx.strokeRect(box.x, box.y, box.width, box.height);

        if (match) {
          // Label
          ctx.fillStyle = 'rgba(34,197,94,0.85)';
          ctx.fillRect(box.x, box.y - 24, box.width, 24);
          ctx.fillStyle = '#fff';
          ctx.font = '14px system-ui';
          ctx.fillText(
            `${match.memberName} (${Math.round(match.confidence * 100)}%)`,
            box.x + 4,
            box.y - 6,
          );

          // Submit attendance if not recently done
          const lastSubmit = recentlySubmittedRef.current.get(match.memberId) ?? 0;
          if (Date.now() - lastSubmit > COOLDOWN_MS) {
            recentlySubmittedRef.current.set(match.memberId, Date.now());

            setRecognitionLog((prev) => {
              const exists = prev.find((r) => r.memberId === match.memberId);
              const event: RecognitionEvent = {
                memberId: match.memberId,
                memberName: match.memberName,
                timestamp: new Date(),
                confidence: match.confidence,
                attendanceSubmitted: false,
              };
              return exists ? prev.map((r) => (r.memberId === match.memberId ? event : r)) : [event, ...prev].slice(0, 20);
            });

            setPendingCount((n) => n + 1);
            recordAttendanceMutation.mutate(match.memberId);

            // Log scanner event (fire-and-forget)
            biometricsApi.logEvent({
              serviceId: selectedServiceId,
              eventStatus: 'RECOGNIZED',
              confidence: match.confidence,
              enrollmentId: match.enrollmentId,
              memberId: match.memberId,
            });
          }
        }
      }
    }, SCAN_INTERVAL_MS);
  }, [selectedServiceId, selectedCameraId, initModels, listCameras, refetchDescriptors, recordAttendanceMutation, toast]);

  const stopScanning = useCallback(() => {
    stopCamera();
    setScannerState('models_ready');
  }, [stopCamera]);

  // ── Derived ───────────────────────────────────────────────────────────────
  const serviceOptions = (servicesData ?? []).map((s: Service) => ({
    value: s.id,
    label: `${s.name} — ${new Date(s.serviceDate).toLocaleDateString()}`,
  }));

  const cameraOptions = cameras.map((c) => ({
    value: c.deviceId,
    label: c.label || `Camera ${cameras.indexOf(c) + 1}`,
  }));

  const recordedCount = recognitionLog.filter((r) => r.attendanceSubmitted).length;
  const isScanning = scannerState === 'scanning';
  const isBusy = ['loading_models', 'requesting_camera'].includes(scannerState);

  const stateLabel: Record<ScannerState, string> = {
    idle: 'Idle',
    loading_models: 'Loading AI models…',
    models_ready: 'Ready',
    requesting_camera: 'Opening camera…',
    camera_ready: 'Camera ready',
    scanning: 'Scanning',
    paused: 'Paused',
    error: 'Error',
  };

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-sm text-slate-500">
        <Link to="/services" className="hover:text-indigo-600">
          Services &amp; Attendance
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-medium text-slate-900">Smart AI Attendance</span>
      </nav>

      <PageHeader
        title="Smart AI Attendance"
        subtitle="Automatically record attendance using facial recognition. All processing happens locally in your browser."
      />

      {/* Error banner */}
      {errorMessage && (
        <Alert variant="error" title="Scanner error">
          {errorMessage}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* ── Left: Camera + controls ────────────────────────────────────── */}
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Camera className="h-5 w-5 text-indigo-600" />
                Camera Preview
                <span className="ml-auto">
                  <Badge
                    variant={
                      scannerState === 'scanning'
                        ? 'success'
                        : scannerState === 'error'
                          ? 'danger'
                          : 'gray'
                    }
                    dot
                  >
                    {stateLabel[scannerState]}
                  </Badge>
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Video + canvas overlay */}
              <div className="relative overflow-hidden rounded-lg bg-slate-900">
                <video
                  ref={videoRef}
                  className="w-full"
                  playsInline
                  muted
                  style={{ display: isScanning || scannerState === 'camera_ready' ? 'block' : 'none' }}
                />
                <canvas
                  ref={canvasRef}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                />
                {!isScanning && scannerState !== 'camera_ready' && (
                  <div className="flex h-48 items-center justify-center text-slate-500">
                    <div className="text-center">
                      {isBusy ? (
                        <Loader2 className="mx-auto mb-2 h-8 w-8 animate-spin text-indigo-400" />
                      ) : (
                        <CameraOff className="mx-auto mb-2 h-8 w-8 opacity-40" />
                      )}
                      <p className="text-sm">{isBusy ? stateLabel[scannerState] : 'Camera off'}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Controls */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Service</label>
                  <Select
                    value={selectedServiceId}
                    onChange={(e) => setSelectedServiceId(e.target.value)}
                    options={serviceOptions}
                    placeholder="Select a service…"
                    disabled={isScanning}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Camera</label>
                  <Select
                    value={selectedCameraId}
                    onChange={(e) => setSelectedCameraId(e.target.value)}
                    options={cameraOptions}
                    placeholder="Default camera"
                    disabled={isScanning}
                  />
                </div>
              </div>

              <div className="flex gap-3">
                {!isScanning ? (
                  <Button
                    onClick={startScanning}
                    isLoading={isBusy}
                    disabled={!selectedServiceId || isBusy}
                    className="flex-1"
                  >
                    <Zap className="mr-1.5 h-4 w-4" />
                    Start Scanning
                  </Button>
                ) : (
                  <Button variant="outline" onClick={stopScanning} className="flex-1">
                    <CameraOff className="mr-1.5 h-4 w-4" />
                    Stop Scanning
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  title="Refresh camera list"
                  onClick={listCameras}
                  disabled={isScanning}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Privacy notice */}
          <Card className="border-indigo-100 bg-indigo-50">
            <CardContent className="pt-4">
              <div className="flex gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
                <div className="text-sm text-indigo-800">
                  <p className="font-medium">Privacy safeguards active</p>
                  <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs text-indigo-700">
                    <li>All face recognition runs locally in this browser — no video is uploaded</li>
                    <li>Only enrolled, consenting members are identified</li>
                    <li>Camera stops automatically when you click Stop Scanning</li>
                    <li>No images are stored; only an attendance record is saved</li>
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ── Right: Stats + recognition log ──────────────────────────────── */}
        <div className="space-y-4">
          {/* Stats */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Session Stats</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4">
              <div className="text-center">
                <p className="text-2xl font-bold text-indigo-600">{recordedCount}</p>
                <p className="text-xs text-slate-500">Recorded</p>
              </div>
              <div className="text-center">
                <p className="text-2xl font-bold text-amber-500">{pendingCount}</p>
                <p className="text-xs text-slate-500">Pending</p>
              </div>
              <div className="col-span-2 flex items-center justify-center gap-1.5 text-xs text-slate-500">
                {navigator.onLine ? (
                  <>
                    <Wifi className="h-3.5 w-3.5 text-green-500" />
                    <span>Online</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5 text-rose-500" />
                    <span>Offline — attendance will sync when reconnected</span>
                  </>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Recognition log */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Users className="h-4 w-4" />
                Recognition Log
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {recognitionLog.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-slate-400">
                  Recognized members will appear here
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {recognitionLog.map((event) => (
                    <li key={event.memberId} className="flex items-center gap-3 px-4 py-3">
                      <CircleDot
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          event.attendanceSubmitted ? 'text-green-500' : 'text-amber-400',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {event.memberName}
                        </p>
                        <p className="text-xs text-slate-400">
                          {event.timestamp.toLocaleTimeString()} ·{' '}
                          {Math.round(event.confidence * 100)}% confidence
                        </p>
                      </div>
                      <Badge
                        variant={event.attendanceSubmitted ? 'success' : 'warning'}
                        size="sm"
                      >
                        {event.attendanceSubmitted ? 'Saved' : 'Pending'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Enroll link */}
          <Card>
            <CardContent className="pt-4 text-sm text-slate-600">
              <p className="font-medium">Need to enroll a member?</p>
              <p className="mt-1 text-xs text-slate-500">
                Open any member profile and click <strong>Enroll Face</strong> under the
                Biometrics tab.
              </p>
              <Link
                to="/members"
                className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline"
              >
                Go to Members <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
