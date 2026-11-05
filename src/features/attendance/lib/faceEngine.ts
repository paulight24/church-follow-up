/**
 * Abstraction layer over @vladmandic/face-api.
 * The underlying library can be swapped without touching the scanner page.
 *
 * Models are loaded from the vladmandic CDN; production deployments should
 * self-host them under /public/models/ instead.
 */

import * as faceapi from '@vladmandic/face-api';

// CDN base for model weights. Override with VITE_FACE_MODELS_URL env var for
// self-hosted models (e.g. /models after copying from node_modules/…/model/).
const MODEL_URL =
  import.meta.env.VITE_FACE_MODELS_URL ??
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1/model';

export type DetectedFace = faceapi.WithFaceDescriptor<
  faceapi.WithFaceLandmarks<{ detection: faceapi.FaceDetection }>
>;

export interface RecognitionMatch {
  memberId: string;
  enrollmentId: string;
  memberName: string;
  distance: number; // Euclidean — lower = more similar
  confidence: number; // 1 − (distance / threshold) normalised to 0–1
}

/** Lower = stricter. Recommended 0.5–0.6; 0.55 is a balanced starting point. */
const DEFAULT_THRESHOLD = 0.55;

let modelsLoaded = false;
let loadPromise: Promise<void> | null = null;

export async function loadModels(): Promise<void> {
  if (modelsLoaded) return;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
    modelsLoaded = true;
  })();

  return loadPromise;
}

export function areModelsLoaded(): boolean {
  return modelsLoaded;
}

/** Detect all faces in a video frame and compute their 128-dim descriptors. */
export async function detectFaces(input: HTMLVideoElement): Promise<DetectedFace[]> {
  return faceapi
    .detectAllFaces(input, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.6 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
}

export interface EnrolledDescriptor {
  memberId: string;
  enrollmentId: string;
  memberName: string;
  descriptor: Float32Array;
}

/** Build a FaceMatcher from the enrolled descriptors fetched from the server. */
export function buildMatcher(
  enrolledDescriptors: EnrolledDescriptor[],
  threshold = DEFAULT_THRESHOLD,
): faceapi.FaceMatcher {
  const labeledDescriptors = enrolledDescriptors.map(
    (e) =>
      new faceapi.LabeledFaceDescriptors(
        // Encode the full data payload in the label so we can recover it on match
        JSON.stringify({ memberId: e.memberId, enrollmentId: e.enrollmentId, memberName: e.memberName }),
        [e.descriptor],
      ),
  );
  return new faceapi.FaceMatcher(labeledDescriptors, threshold);
}

/** Match a detected face against enrolled descriptors. Returns null if no match. */
export function matchFace(
  detectedDescriptor: Float32Array,
  matcher: faceapi.FaceMatcher,
): RecognitionMatch | null {
  const result = matcher.findBestMatch(detectedDescriptor);
  if (result.label === 'unknown') return null;

  try {
    const payload: { memberId: string; enrollmentId: string; memberName: string } =
      JSON.parse(result.label);
    const threshold = (matcher as unknown as { distanceThreshold: number }).distanceThreshold;
    const confidence = Math.max(0, Math.min(1, 1 - result.distance / (threshold || DEFAULT_THRESHOLD)));

    return {
      memberId: payload.memberId,
      enrollmentId: payload.enrollmentId,
      memberName: payload.memberName,
      distance: result.distance,
      confidence,
    };
  } catch {
    return null;
  }
}

/** Average multiple descriptors from enrollment captures (better accuracy). */
export function averageDescriptors(descriptors: Float32Array[]): Float32Array {
  if (descriptors.length === 0) throw new Error('No descriptors to average');
  const size = descriptors[0].length;
  const avg = new Float32Array(size);
  for (const d of descriptors) {
    for (let i = 0; i < size; i++) avg[i] += d[i];
  }
  for (let i = 0; i < size; i++) avg[i] /= descriptors.length;
  return avg;
}

/** Compute an enrollment quality score (0–1) from face detection metrics. */
export function computeQuality(face: DetectedFace): number {
  const { score } = face.detection;
  const box = face.detection.box;
  const area = box.width * box.height;
  // Higher detection score + reasonable face size = better quality
  const areaScore = Math.min(1, area / 10000); // 100×100px+ = good
  return (score + areaScore) / 2;
}
