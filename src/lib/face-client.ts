/**
 * Client-Side Face Recognition using face-api.js
 * Runs inside the browser via WebGL / WASM.
 *
 * Uses the high-accuracy model suite in /public/models:
 * - SsdMobilenetv1 for multi-scale face detection (far better recall on group shots)
 * - FaceLandmark68Net (full 68-point alignment) for precise face normalization
 * - FaceRecognitionNet (ResNet-34) for 128-d FaceNet embeddings
 */

declare global {
  interface Window {
    faceapi: any;
  }
}

let modelsLoaded = false;
let loadPromise: Promise<void> | null = null;

export async function loadFaceApiScript(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (window.faceapi) return;

  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="/face-api.min.js"]');
    if (existing) {
      if (window.faceapi) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', (e) => reject(e));
      return;
    }

    const script = document.createElement('script');
    script.src = '/face-api.min.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = (err) =>
      reject(new Error('Failed to load /face-api.min.js: ' + err));
    document.head.appendChild(script);
  });
}

export async function loadFaceModels(
  onProgress?: (text: string) => void
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (modelsLoaded) return;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      onProgress?.('Loading face engine...');
      await loadFaceApiScript();

      const faceapi = window.faceapi;
      if (!faceapi) {
        throw new Error('face-api.js failed to initialize');
      }

      onProgress?.('Loading SSD MobileNet & landmark models...');
      const MODEL_URL = '/models';

      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]);

      modelsLoaded = true;
      onProgress?.('Face recognition ready');
    } catch (err) {
      // Allow retries if initial load failed transiently
      loadPromise = null;
      throw err;
    }
  })();

  return loadPromise;
}

export interface DetectedFace {
  descriptor: number[];
  confidence?: number;
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

/**
 * Draw an image/video/canvas onto an offscreen canvas bounded to maxDim on its longest side.
 * Prevents WebGL max-texture-size failures on high-res DSLR uploads while preserving detail.
 */
function prepareDetectionCanvas(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  maxDim: number = 1600
): HTMLCanvasElement {
  const srcWidth =
    (source as HTMLVideoElement).videoWidth ||
    (source as HTMLImageElement).naturalWidth ||
    source.width ||
    640;
  const srcHeight =
    (source as HTMLVideoElement).videoHeight ||
    (source as HTMLImageElement).naturalHeight ||
    source.height ||
    480;

  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  }
  return canvas;
}

/**
 * Detect all faces in an event photo using SsdMobilenetv1 + full 68-point landmarks.
 * Returns normalized bounding boxes (0..1) and 128-d FaceNet descriptors.
 */
export async function detectAllFacesInImage(
  imageSource: HTMLImageElement | HTMLCanvasElement
): Promise<DetectedFace[]> {
  await loadFaceModels();
  const faceapi = window.faceapi;

  const canvas = prepareDetectionCanvas(imageSource, 1600);
  const width = canvas.width;
  const height = canvas.height;

  const options = new faceapi.SsdMobilenetv1Options({
    minConfidence: 0.42,
    maxResults: 40,
  });

  const detections = await faceapi
    .detectAllFaces(canvas, options)
    .withFaceLandmarks(false)
    .withFaceDescriptors();

  return detections.map((det: any) => {
    const box = det.detection.box;
    return {
      descriptor: Array.from(det.descriptor),
      confidence: Number(det.detection.score?.toFixed(3) ?? 0),
      box: {
        x: Math.max(0, box.x / width),
        y: Math.max(0, box.y / height),
        width: Math.min(1, box.width / width),
        height: Math.min(1, box.height / height),
      },
    };
  });
}

/**
 * Detect the primary foreground face from a camera canvas, video stream, or uploaded selfie.
 * Selects the largest high-confidence face so background passersby don't hijack a selfie.
 */
export async function detectSingleFace(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): Promise<DetectedFace | null> {
  await loadFaceModels();
  const faceapi = window.faceapi;

  const canvas = prepareDetectionCanvas(source, 1024);
  const width = canvas.width;
  const height = canvas.height;

  const options = new faceapi.SsdMobilenetv1Options({
    minConfidence: 0.45,
    maxResults: 10,
  });

  const detections = await faceapi
    .detectAllFaces(canvas, options)
    .withFaceLandmarks(false)
    .withFaceDescriptors();

  if (!detections || detections.length === 0) return null;

  // Prefer the most prominent foreground face (area * confidence)
  const best = [...detections].sort((a: any, b: any) => {
    const areaA = a.detection.box.width * a.detection.box.height * (a.detection.score || 1);
    const areaB = b.detection.box.width * b.detection.box.height * (b.detection.score || 1);
    return areaB - areaA;
  })[0];

  const box = best.detection.box;
  return {
    descriptor: Array.from(best.descriptor),
    confidence: Number(best.detection.score?.toFixed(3) ?? 0),
    box: {
      x: Math.max(0, box.x / width),
      y: Math.max(0, box.y / height),
      width: Math.min(1, box.width / width),
      height: Math.min(1, box.height / height),
    },
  };
}

/**
 * Load an image File into an HTMLImageElement (honors EXIF orientation in modern browsers).
 */
export function fileToImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
