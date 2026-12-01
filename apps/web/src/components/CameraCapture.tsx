import { Camera, RefreshCw, Upload, UserCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface CameraCaptureProps {
  onSelfieCaptured: (file: File) => void;
  disabled?: boolean;
}

export default function CameraCapture({ onSelfieCaptured, disabled }: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraActive]);

  const startCamera = async () => {
    setErrorMsg(null);
    setStatusMsg('Starting camera...');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setStatusMsg('Center your face and tap Scan my face.');
    } catch (err) {
      stopCamera();
      setStatusMsg(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to access camera. Try uploading a selfie instead.'
      );
    }
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setErrorMsg('Camera preview is warming up. Please wait a moment and try again.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg('Capturing selfie...');
    try {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser canvas unavailable');
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92)
      );
      if (!blob) {
        throw new Error('Could not capture camera image');
      }
      const file = new File([blob], 'selfie.jpg', { type: 'image/jpeg' });
      stopCamera();
      setStatusMsg(null);
      onSelfieCaptured(file);
    } catch (err) {
      setStatusMsg(null);
      setErrorMsg(err instanceof Error ? err.message : 'Camera capture failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSelfieUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setStatusMsg(null);
    stopCamera();
    onSelfieCaptured(file);
  };

  const handlePortraitDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (disabled || busy) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    stopCamera();
    onSelfieCaptured(file);
  };

  return (
    <div className="space-y-4">
      {cameraActive ? (
        <div className="space-y-3.5">
          <div className="relative rounded-xl overflow-hidden bg-neutral-950 border border-neutral-800 aspect-[4/3] max-w-md mx-auto shadow-sm">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
              aria-hidden="true"
            >
              <div className="w-40 h-52 sm:w-44 sm:h-56 rounded-full border-2 border-dashed border-white/45" />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={captureFromVideo}
              disabled={busy || disabled}
              className="btn-primary py-2.5 px-5"
            >
              <UserCheck className="w-4 h-4" />
              {busy ? 'Scanning...' : 'Scan my face'}
            </button>
            <button type="button" onClick={stopCamera} className="btn-secondary py-2.5 px-4">
              <RefreshCw className="w-4 h-4" />
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled && !busy) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handlePortraitDrop}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-3.5 transition-colors duration-150 ${
            dragOver
              ? 'border-[#C85A32] bg-[#C85A32]/5'
              : 'border-neutral-200 bg-stone-50/60'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={startCamera}
              disabled={busy || disabled}
              className="btn-primary py-2.5 px-5"
            >
              <Camera className="w-4 h-4" />
              Take quick selfie
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy || disabled}
              className="btn-secondary py-2.5 px-4 bg-white"
            >
              <Upload className="w-4 h-4" />
              Upload portrait
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleSelfieUpload}
              className="hidden"
            />
          </div>
          <span className="text-[11px] text-neutral-400 pr-1">
            {dragOver ? 'Drop portrait to scan' : 'Or drop a portrait photo here'}
          </span>
        </div>
      )}

      {statusMsg && <p className="text-xs font-mono text-neutral-500">{statusMsg}</p>}
      {errorMsg && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
