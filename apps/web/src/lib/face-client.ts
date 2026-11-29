/**
 * Browser-side Face Recognition using face-api.js + /models weights.
 */

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    faceapi?: any;
  }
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

let modelsLoaded = false;
let loadPromise: Promise<void> | null = null;

export async function loadFaceApiScript(): Promise<void> {
  if (typeof window === 'undefined' || window.faceapi) return;

  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="/face-api.min.js"]');
    if (existing) {
      if (window.faceapi) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', (err) => reject(err), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = '/face-api.min.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = (err) => reject(new Error(`Failed to load /face-api.min.js: ${String(err)}`));
    document.head.appendChild(script);
  });
}

export async function loadFaceModels(onProgress?: (text: string) => void): Promise<void> {
  if (typeof window === 'undefined' || modelsLoaded) return;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      onProgress?.('Loading face engine...');
      await loadFaceApiScript();

      const faceapi = window.faceapi;
      if (!faceapi) {
        throw new Error('face-api.js failed to initialize');
      }

      onProgress?.('Loading SSD MobileNet & 68-point landmark models...');
      const MODEL_URL = '/models';
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]);

      modelsLoaded = true;
      onProgress?.('Face recognition ready');
    } catch (err) {
      loadPromise = null;
      throw err;
    }
  })();

  return loadPromise;
}

function prepareDetectionCanvas(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  maxDim: number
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
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.drawImage(source, 0, 0, width, height);
  return canvas;
}

export async function detectAllFacesInImage(
  imageSource: HTMLImageElement | HTMLCanvasElement
): Promise<DetectedFace[]> {
  await loadFaceModels();
  const faceapi = window.faceapi;
  const canvas = prepareDetectionCanvas(imageSource, 1600);
  const { width, height } = canvas;

  const options = new faceapi.SsdMobilenetv1Options({
    minConfidence: 0.42,
    maxResults: 40,
  });

  const detections = await faceapi
    .detectAllFaces(canvas, options)
    .withFaceLandmarks(false)
    .withFaceDescriptors();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return detections.map((det: any) => {
    const box = det.detection.box;
    return {
      descriptor: Array.from(det.descriptor as Float32Array),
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

export async function detectSingleFace(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): Promise<DetectedFace | null> {
  await loadFaceModels();
  const faceapi = window.faceapi;
  const canvas = prepareDetectionCanvas(source, 1024);
  const { width, height } = canvas;

  const options = new faceapi.SsdMobilenetv1Options({
    minConfidence: 0.45,
    maxResults: 10,
  });

  const detections = await faceapi
    .detectAllFaces(canvas, options)
    .withFaceLandmarks(false)
    .withFaceDescriptors();

  if (!detections || detections.length === 0) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const best = [...detections].sort((a: any, b: any) => {
    const scoreA = a.detection.box.width * a.detection.box.height * (a.detection.score || 1);
    const scoreB = b.detection.box.width * b.detection.box.height * (b.detection.score || 1);
    return scoreB - scoreA;
  })[0];

  const box = best.detection.box;
  return {
    descriptor: Array.from(best.descriptor as Float32Array),
    confidence: Number(best.detection.score?.toFixed(3) ?? 0),
    box: {
      x: Math.max(0, box.x / width),
      y: Math.max(0, box.y / height),
      width: Math.min(1, box.width / width),
      height: Math.min(1, box.height / height),
    },
  };
}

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
