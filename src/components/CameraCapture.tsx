'use client';

import { useRef, useState, useCallback, useEffect } from 'react';
import {
  loadFaceModels,
  detectSingleFace,
  fileToImageElement,
} from '@/lib/face-client';

interface CameraCaptureProps {
  onCapture: (imageBlob: Blob, descriptor?: number[]) => void;
  onCancel?: () => void;
  loading?: boolean;
  accentColor?: string;
}

type InputMode = 'camera' | 'upload';

export default function CameraCapture({
  onCapture,
  onCancel,
  loading = false,
  accentColor = '#18181b',
}: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [mode, setMode] = useState<InputMode>('camera');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [descriptor, setDescriptor] = useState<number[] | null>(null);
  const [confidence, setConfidence] = useState<number | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [faceStatus, setFaceStatus] = useState<string | null>(null);
  const [modelsReady, setModelsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');

  useEffect(() => {
    loadFaceModels((s) => setFaceStatus(s))
      .then(() => {
        setModelsReady(true);
        setFaceStatus('Ready');
      })
      .catch(() => {
        setFaceStatus('Could not load face models');
      });
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (mode !== 'camera') return;
    try {
      setError(null);
      stopStream();
      const ms = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 960 }, height: { ideal: 720 } },
      });
      streamRef.current = ms;
      if (videoRef.current) videoRef.current.srcObject = ms;
    } catch {
      setError('Camera access denied. Use "Upload photo" below or enable camera permissions.');
    }
  }, [facing, mode, stopStream]);

  useEffect(() => {
    if (mode === 'camera' && !capturedImage) {
      startCamera();
    } else {
      stopStream();
    }
    return () => stopStream();
  }, [mode, facing, capturedImage, startCamera, stopStream]);

  const analyzeSource = async (
    source: HTMLCanvasElement | HTMLImageElement,
    blob: Blob
  ) => {
    setCapturedBlob(blob);
    setDetecting(true);
    setConfidence(null);
    setDescriptor(null);
    setFaceStatus('Extracting facial geometry...');
    try {
      const face = await detectSingleFace(source);
      if (face?.descriptor?.length === 128) {
        setDescriptor(face.descriptor);
        setConfidence(face.confidence ?? null);
        const pct = face.confidence ? ` (${Math.round(face.confidence * 100)}%)` : '';
        setFaceStatus(`Face detected${pct}`);
      } else {
        setDescriptor(null);
        setFaceStatus('No clear face detected — try facing forward in brighter light');
      }
    } catch {
      setDescriptor(null);
      setFaceStatus('Face detection failed — please try another photo');
    } finally {
      setDetecting(false);
    }
  };

  const capture = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0);
    setCapturedImage(canvas.toDataURL('image/jpeg', 0.92));

    canvas.toBlob(
      async (blob) => {
        if (!blob) return;
        await analyzeSource(canvas, blob);
      },
      'image/jpeg',
      0.92
    );
  };

  const handleFileUpload = async (file: File) => {
    setError(null);
    const previewUrl = URL.createObjectURL(file);
    setCapturedImage(previewUrl);
    try {
      const img = await fileToImageElement(file);
      await analyzeSource(img, file);
    } catch {
      setFaceStatus('Could not read uploaded image');
    }
  };

  const resetCapture = () => {
    setCapturedImage(null);
    setCapturedBlob(null);
    setDescriptor(null);
    setConfidence(null);
    setFaceStatus(modelsReady ? 'Ready' : null);
  };

  const confirm = () => {
    if (capturedBlob && descriptor?.length === 128) {
      onCapture(capturedBlob, descriptor);
    }
  };

  return (
    <div className="space-y-4">
      <canvas ref={canvasRef} className="hidden" />

      {/* Input mode switch */}
      {!capturedImage && (
        <div className="flex justify-center">
          <div className="inline-flex border border-neutral-200 rounded p-0.5 bg-white">
            <button
              type="button"
              onClick={() => {
                setMode('camera');
                setError(null);
              }}
              className={`text-xs px-3 py-1.5 rounded transition-colors duration-150 ${
                mode === 'camera'
                  ? 'bg-neutral-900 text-white font-medium'
                  : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              Use camera
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('upload');
                setError(null);
              }}
              className={`text-xs px-3 py-1.5 rounded transition-colors duration-150 ${
                mode === 'upload'
                  ? 'bg-neutral-900 text-white font-medium'
                  : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              Upload photo
            </button>
          </div>
        </div>
      )}

      {capturedImage ? (
        <div className="relative">
          <img
            src={capturedImage}
            alt="Selfie preview"
            className="w-full max-w-sm mx-auto rounded border border-neutral-200 object-cover max-h-80"
          />
          <div className="mt-3 text-center">
            {detecting && (
              <span className="text-[11px] font-mono text-neutral-500 uppercase tracking-wider">
                {faceStatus || 'Scanning face...'}
              </span>
            )}
            {!detecting && descriptor && (
              <span className="text-[11px] font-mono text-green-700 uppercase tracking-wider">
                ✓ {faceStatus || `Face locked${confidence ? ` (${Math.round(confidence * 100)}%)` : ''}`}
              </span>
            )}
            {!detecting && !descriptor && faceStatus && (
              <span className="text-[11px] font-mono text-amber-700">
                {faceStatus}
              </span>
            )}
          </div>
          {loading && (
            <div className="absolute inset-0 bg-neutral-950/70 rounded flex items-center justify-center">
              <div className="text-center text-white">
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin mx-auto mb-2" />
                <p className="text-xs font-mono">Matching photos...</p>
              </div>
            </div>
          )}
          {!loading && (
            <div className="flex justify-center gap-2.5 mt-4">
              <button onClick={resetCapture} className="btn-secondary text-xs">
                {mode === 'upload' ? 'Choose another' : 'Retake'}
              </button>
              <button
                onClick={confirm}
                disabled={detecting || !descriptor}
                className="text-white text-xs font-medium px-4 py-2 rounded transition-opacity duration-150 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ backgroundColor: accentColor }}
              >
                Find my photos
              </button>
            </div>
          )}
        </div>
      ) : mode === 'upload' ? (
        <div className="max-w-sm mx-auto">
          <label className="block border border-dashed border-neutral-300 hover:border-neutral-500 rounded p-8 text-center cursor-pointer transition-colors bg-stone-50/60">
            <p className="text-sm font-medium text-neutral-800">Choose a clear selfie</p>
            <p className="text-xs text-neutral-500 mt-1">
              Front-facing portrait from your photo library works best
            </p>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
              }}
            />
          </label>
          {onCancel && (
            <div className="mt-4 text-center">
              <button onClick={onCancel} className="btn-secondary text-xs">
                Cancel
              </button>
            </div>
          )}
        </div>
      ) : error ? (
        <div className="border border-neutral-200 rounded p-6 text-center bg-white max-w-sm mx-auto">
          <p className="text-sm text-red-600 mb-4">{error}</p>
          <div className="flex justify-center gap-2">
            <button onClick={() => setMode('upload')} className="btn-primary text-xs">
              Upload a photo instead
            </button>
            <button onClick={startCamera} className="btn-secondary text-xs">
              Retry camera
            </button>
          </div>
        </div>
      ) : (
        <div>
          <div className="relative w-full max-w-sm mx-auto rounded overflow-hidden bg-neutral-950 border border-neutral-200 aspect-[4/3]">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${facing === 'user' ? 'scale-x-[-1]' : ''}`}
            />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-40 h-52 border border-dashed border-white/35 rounded-[50%]" />
            </div>
          </div>

          <div className="flex justify-center items-center gap-3 mt-4">
            {onCancel && (
              <button onClick={onCancel} className="btn-secondary text-xs py-1.5 px-3">
                Cancel
              </button>
            )}
            <button
              onClick={capture}
              disabled={!modelsReady}
              className="w-12 h-12 rounded-full bg-white border-[3px] border-neutral-900 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
              title="Take selfie"
            >
              <div
                className="w-8 h-8 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
            </button>
            <button
              onClick={() => {
                setFacing((p) => (p === 'user' ? 'environment' : 'user'));
                resetCapture();
              }}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Flip
            </button>
          </div>
          <p className="text-center text-[10px] font-mono text-neutral-400 mt-2 uppercase tracking-wider">
            {modelsReady
              ? 'Selfies stay on your device · only the vector is matched'
              : faceStatus || 'Loading face engine...'}
          </p>
        </div>
      )}
    </div>
  );
}
