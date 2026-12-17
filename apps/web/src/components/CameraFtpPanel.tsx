import type { CameraFtpConfigResponse } from '@snapshare/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

type CameraBrandTab = 'sony' | 'canon' | 'nikon' | 'relay';

interface CameraFtpPanelProps {
  occasionId: string;
  onNewCameraPhotos: () => void;
  onFtpStateChange?: (state: { configured: boolean; enabled: boolean; uploadedCount: number }) => void;
}

export default function CameraFtpPanel({
  occasionId,
  onNewCameraPhotos,
  onFtpStateChange,
}: CameraFtpPanelProps) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [brandTab, setBrandTab] = useState<CameraBrandTab>('sony');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const prevUploadedCountRef = useRef<number | null>(null);
  const onNewPhotosRef = useRef(onNewCameraPhotos);
  const onFtpStateChangeRef = useRef(onFtpStateChange);
  onNewPhotosRef.current = onNewCameraPhotos;
  onFtpStateChangeRef.current = onFtpStateChange;

  const ftpQuery = useQuery({
    queryKey: ['occasion-ftp', occasionId],
    queryFn: () => api.occasions.getFtpConfig(occasionId),
    enabled: Boolean(occasionId),
    refetchInterval: (query) => (query.state.data?.enabled ? 4000 : false),
  });

  const config = ftpQuery.data;

  useEffect(() => {
    if (!config) return;
    onFtpStateChangeRef.current?.({
      configured: config.configured,
      enabled: config.enabled,
      uploadedCount: config.uploadedCount,
    });
    if (
      prevUploadedCountRef.current !== null &&
      config.uploadedCount > prevUploadedCountRef.current
    ) {
      onNewPhotosRef.current();
    }
    prevUploadedCountRef.current = config.uploadedCount;
  }, [config]);

  const copyValue = async (key: string, value: string | null | undefined) => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const applyConfigUpdate = (next: CameraFtpConfigResponse) => {
    queryClient.setQueryData(['occasion-ftp', occasionId], next);
  };

  const handleEnableFtp = async () => {
    setErrorMsg(null);
    setBusyAction('enable');
    try {
      const next = await api.occasions.setupFtp(occasionId, {
        enabled: true,
        autoIndex: true,
        ignoreRawFiles: true,
      });
      applyConfigUpdate(next);
      setExpanded(true);
      if (!next.serverRunning) {
        setBrandTab('relay');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to enable Camera FTP');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePatch = async (patch: {
    enabled?: boolean;
    autoIndex?: boolean;
    ignoreRawFiles?: boolean;
  }) => {
    setErrorMsg(null);
    setBusyAction('update');
    try {
      const next = await api.occasions.updateFtp(occasionId, patch);
      applyConfigUpdate(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update FTP setting');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRotatePassword = async () => {
    setErrorMsg(null);
    setBusyAction('rotate');
    try {
      const next = await api.occasions.rotateFtpPassword(occasionId);
      applyConfigUpdate(next);
      setShowPassword(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to rotate camera password');
    } finally {
      setBusyAction(null);
    }
  };

  if (ftpQuery.isLoading || !config) {
    return null;
  }

  if (!config.configured) {
    return (
      <div
        data-testid="camera-ftp-inactive"
        className="surface-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-white/95"
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-stone-100 border border-neutral-200/90 text-neutral-900 flex items-center justify-center shrink-0">
            <Wifi className="w-4 h-4 text-[#C85A32]" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-display font-semibold text-neutral-900 flex flex-wrap items-center gap-2">
              <span>Camera Direct FTP Ingest</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-stone-100 text-neutral-600 border border-neutral-200">
                Sony · Canon · Nikon · Fuji
              </span>
            </p>
            <p className="text-[11px] text-neutral-500">
              Point your camera&apos;s built-in FTP client directly at this occasion to upload
              shots straight from the shutter.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleEnableFtp()}
          disabled={busyAction === 'enable'}
          className="btn-secondary text-xs py-1.5 px-3.5 shrink-0"
        >
          <Radio className="w-3.5 h-3.5 text-[#C85A32]" />
          {busyAction === 'enable' ? 'Provisioning...' : 'Enable Camera FTP'}
        </button>

        {errorMsg && (
          <p className="w-full text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
      </div>
    );
  }

  const relayOrigin = config.ingestPushUrl.replace(/\/api\/v1\/ingest\/ftp-push$/, '');
  const relayCommand = `python -m app.domains.ftp.bridge --api-url ${relayOrigin} --user ${config.username ?? ''} --password ${config.password ?? '<password>'} --port ${config.port}`;

  return (
    <div
      data-testid="camera-ftp-active"
      className="rounded-2xl bg-neutral-950 text-white border border-neutral-800 shadow-lg p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono uppercase tracking-wider border ${
              config.enabled
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                config.enabled ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {config.enabled ? 'Camera FTP Ready' : 'FTP Paused'}
          </span>

          <div className="min-w-0">
            <p className="text-xs font-display font-semibold text-white truncate">
              Direct Camera FTP{' '}
              <span className="font-mono text-[#FF9B71] font-normal">
                ({config.username})
              </span>
            </p>
            <p className="text-[11px] text-neutral-400 tabular-nums">
              {config.uploadedCount} uploaded
              {config.rawSkippedCount > 0 ? ` · ${config.rawSkippedCount} RAW skipped` : ''}
              {config.failedCount > 0 ? ` · ${config.failedCount} failed` : ''}
              {config.lastFileName ? ` · Latest: ${config.lastFileName}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white hover:bg-white/15 transition-colors"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Setup &amp; credentials
          </button>
          <button
            type="button"
            onClick={() => void ftpQuery.refetch()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white hover:bg-white/15 transition-colors"
            title="Refresh FTP counters"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${ftpQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={busyAction === 'update'}
            onClick={() => void handlePatch({ enabled: !config.enabled })}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white hover:bg-white/15 transition-colors"
          >
            {config.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {config.enabled ? 'Pause' : 'Resume'}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="pt-3 border-t border-white/10 space-y-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                <span>FTP Server</span>
                <button
                  type="button"
                  onClick={() => void copyValue('host', config.host)}
                  className="text-neutral-300 hover:text-white inline-flex items-center gap-1"
                >
                  {copiedField === 'host' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedField === 'host' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-xs font-mono text-white truncate">{config.host}</p>
            </div>

            <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                <span>Port (PASV / EPSV)</span>
                <button
                  type="button"
                  onClick={() => void copyValue('port', String(config.port))}
                  className="text-neutral-300 hover:text-white inline-flex items-center gap-1"
                >
                  {copiedField === 'port' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedField === 'port' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-xs font-mono text-white">{config.port}</p>
            </div>

            <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                <span>Camera Username</span>
                <button
                  type="button"
                  onClick={() => void copyValue('user', config.username)}
                  className="text-neutral-300 hover:text-white inline-flex items-center gap-1"
                >
                  {copiedField === 'user' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedField === 'user' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-xs font-mono text-[#FF9B71] truncate">{config.username}</p>
            </div>

            <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                <span>Camera Password</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="text-neutral-300 hover:text-white"
                    aria-label={showPassword ? 'Hide camera password' : 'Show camera password'}
                  >
                    {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyValue('pass', config.password)}
                    className="text-neutral-300 hover:text-white inline-flex items-center gap-1"
                  >
                    {copiedField === 'pass' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedField === 'pass' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              <p className="text-xs font-mono text-white tracking-wider truncate">
                {showPassword ? config.password : '••••••••••'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-neutral-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.autoIndex}
                  disabled={busyAction === 'update'}
                  onChange={(e) => void handlePatch({ autoIndex: e.target.checked })}
                  className="rounded border-white/30 bg-white/10 text-[#C85A32]"
                />
                <span>Auto-index uploaded shots with Face AI</span>
              </label>
              <label className="inline-flex items-center gap-2 text-neutral-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.ignoreRawFiles}
                  disabled={busyAction === 'update'}
                  onChange={(e) => void handlePatch({ ignoreRawFiles: e.target.checked })}
                  className="rounded border-white/30 bg-white/10 text-[#C85A32]"
                />
                <span>Skip RAW &amp; sidecars (.CR3, .ARW, .NEF)</span>
              </label>
            </div>

            <button
              type="button"
              disabled={busyAction === 'rotate'}
              onClick={() => void handleRotatePassword()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-[11px] text-neutral-200 hover:bg-white/15 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#FF9B71]" />
              {busyAction === 'rotate' ? 'Rotating...' : 'Rotate password'}
            </button>
          </div>

          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-neutral-200">
                Camera Setup Instructions
              </span>
              <div className="inline-flex rounded-lg bg-black/40 border border-white/10 p-0.5 text-[11px]">
                {(
                  [
                    { id: 'sony', label: 'Sony' },
                    { id: 'canon', label: 'Canon' },
                    { id: 'nikon', label: 'Nikon / Fuji' },
                    { id: 'relay', label: 'Hotspot Relay' },
                  ] as Array<{ id: CameraBrandTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBrandTab(t.id)}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      brandTab === t.id
                        ? 'bg-white text-neutral-950 font-semibold'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {brandTab === 'sony' && (
              <p className="text-[11px] text-neutral-300 leading-relaxed">
                On Sony (α7 IV, α7R V, α9, α1): <strong className="text-white">Network → Transfer/Remote → FTP Transfer Func → Server Setting</strong>. Set{' '}
                <strong className="text-white">Destination Settings</strong> to Host <code className="text-[#FF9B71]">{config.host}</code>, Port <code className="text-[#FF9B71]">{config.port}</code>,{' '}
                <strong className="text-white">Passive Mode: ON</strong>, Directory <code className="text-white">/</code>, JPEG Only, and enter your username/password above. Enable <strong className="text-white">Auto FTP Transfer</strong>.
              </p>
            )}
            {brandTab === 'canon' && (
              <p className="text-[11px] text-neutral-300 leading-relaxed">
                On Canon (EOS R5 / R6 II / R3): <strong className="text-white">Network Settings → Connection Settings → Built-in Wi-Fi / Smartphone Hotspot → FTP Transfer</strong>. Choose <strong className="text-white">Passive Mode: Enable</strong>, enter Server <code className="text-[#FF9B71]">{config.host}</code>, Port <code className="text-[#FF9B71]">{config.port}</code>, Root Folder, and enable <strong className="text-white">Automatic Image Transfer (JPEG)</strong>.
              </p>
            )}
            {brandTab === 'nikon' && (
              <p className="text-[11px] text-neutral-300 leading-relaxed">
                On Nikon (Z6 III / Z8 / Z9) &amp; Fujifilm (X-H2 / X-T5): go to <strong className="text-white">Network Menu → Connect to FTP Server</strong>, set <strong className="text-white">PASV Mode: ON</strong>, Server <code className="text-[#FF9B71]">{config.host}</code>, Port <code className="text-[#FF9B71]">{config.port}</code>, Login Method: User ID, and toggle <strong className="text-white">Auto Upload (JPEG)</strong>.
              </p>
            )}
            {brandTab === 'relay' && (
              <div className="space-y-2 text-[11px] text-neutral-300">
                <p>
                  {config.serverRunning
                    ? 'Direct cloud TCP FTP is active, or you can run a local Wi-Fi hotspot relay if venue Wi-Fi blocks outbound FTP:'
                    : 'This HTTP cloud deployment accepts HTTPS push ingest. Run this lightweight FTP relay on a laptop/Raspberry Pi on your camera hotspot, or set FTP_ENABLED=true on a TCP-enabled host:'}
                </p>
                <div className="flex items-center gap-2 bg-black/50 border border-white/10 rounded-lg px-3 py-2 font-mono text-[10px] text-neutral-200 overflow-x-auto">
                  <code className="whitespace-nowrap flex-1">{relayCommand}</code>
                  <button
                    type="button"
                    onClick={() => void copyValue('relay', relayCommand)}
                    className="shrink-0 text-neutral-300 hover:text-white inline-flex items-center gap-1"
                  >
                    {copiedField === 'relay' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedField === 'relay' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs text-red-200 bg-red-500/15 border border-red-400/30 rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
