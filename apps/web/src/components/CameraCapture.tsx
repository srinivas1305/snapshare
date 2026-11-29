import { isValidFaceNetVector } from '@snapshare/shared';
import { Camera, RefreshCw, Upload, UserCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { detectSingleFace, fileToImageElement, loadFaceModels } from '@/lib/face-client';

interface CameraCaptureProps {
  onDescriptorCaptured: (descriptor: number[]) => void;
  disabled?: boolean;
}

export default function CameraCapture({ onDescriptorCaptured, disabled }: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [busy, setBusy] = useState(false);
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

  const startCamera = async () => {
    setErrorMsg(null);
    setStatusMsg('Preparing camera & face engine...');
    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } },
        }),
        loadFaceModels((msg) => setStatusMsg(msg)),
      ]);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
      setStatusMsg('Center your face and tap Scan Face.');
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
    if (!video) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg('Extracting facial signature...');
    try {
      const detected = await detectSingleFace(video);
      if (!detected || !isValidFaceNetVector(detected.descriptor)) {
        setErrorMsg('No clear face detected. Ensure good lighting and look toward the camera.');
        return;
      }
      stopCamera();
      setStatusMsg(null);
      onDescriptorCaptured(detected.descriptor);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Face scan failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSelfieUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    setErrorMsg(null);
    setStatusMsg('Analyzing uploaded portrait...');
    try {
      await loadFaceModels((msg) => setStatusMsg(msg));
      const img = await fileToImageElement(file);
      const detected = await detectSingleFace(img);
      if (!detected || !isValidFaceNetVector(detected.descriptor)) {
        setErrorMsg('No clear face detected in that photo. Please try a front-facing portrait.');
        return;
      }
      stopCamera();
      setStatusMsg(null);
      onDescriptorCaptured(detected.descriptor);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not inspect photo');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {cameraActive ? (
        <div className="space-y-3">
          <div className="relative rounded-lg overflow-hidden bg-neutral-950 border border-neutral-800 aspect-[4/3] max-w-md mx-auto">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={captureFromVideo}
              disabled={busy || disabled}
              className="btn-primary"
            >
              <UserCheck className="w-4 h-4" />
              {busy ? 'Scanning...' : 'Scan my face'}
            </button>
            <button type="button" onClick={stopCamera} className="btn-secondary">
              <RefreshCw className="w-4 h-4" />
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={startCamera}
            disabled={busy || disabled}
            className="btn-primary"
          >
            <Camera className="w-4 h-4" />
            Take quick selfie
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || disabled}
            className="btn-secondary"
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
      )}

      {statusMsg && <p className="text-xs font-mono text-neutral-500">{statusMsg}</p>}
      {errorMsg && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
