import type { DeliveryCreateResponse } from '@snapshare/api-client';
import { Check, Copy, ExternalLink, Mail, MessageCircle, Send } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';

interface DeliveryPanelProps {
  accessCode: string;
  photoIds: string[];
  matchToken?: string | null;
  useAuth?: boolean;
  accentColor?: string;
}

export default function DeliveryPanel({
  accessCode,
  photoIds,
  matchToken,
  useAuth = false,
  accentColor = '#18181b',
}: DeliveryPanelProps) {
  const [channel, setChannel] = useState<'EMAIL' | 'WHATSAPP'>('WHATSAPP');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DeliveryCreateResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (photoIds.length === 0) return;

    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const created = await api.delivery.create(
        accessCode,
        {
          channel,
          recipientEmail: channel === 'EMAIL' ? recipientEmail.trim() : undefined,
          recipientPhone: channel === 'WHATSAPP' ? recipientPhone.trim() || undefined : undefined,
          photoIds,
          token: matchToken ?? undefined,
        },
        useAuth
      );
      setResult(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create delivery pack');
    } finally {
      setSubmitting(false);
    }
  };

  const packPath = result ? `/gallery/${accessCode}/delivery/${result.deliveryId}` : '';
  const packOriginUrl =
    typeof window !== 'undefined' && packPath ? `${window.location.origin}${packPath}` : packPath;

  const copyPackLink = async () => {
    if (!packOriginUrl) return;
    await navigator.clipboard.writeText(packOriginUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="surface-well p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-display font-semibold text-neutral-900">
            Save or Send Personal Pack
          </h3>
          <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
            Generate a permanent pack link for your {photoIds.length} selected photo
            {photoIds.length === 1 ? '' : 's'}.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-1 text-xs">
          <button
            type="button"
            onClick={() => setChannel('WHATSAPP')}
            className={`px-3 py-1 rounded-md transition-all duration-150 inline-flex items-center gap-1.5 ${
              channel === 'WHATSAPP'
                ? 'bg-neutral-900 text-white font-medium shadow-sm'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp
          </button>
          <button
            type="button"
            onClick={() => setChannel('EMAIL')}
            className={`px-3 py-1 rounded-md transition-all duration-150 inline-flex items-center gap-1.5 ${
              channel === 'EMAIL'
                ? 'bg-neutral-900 text-white font-medium shadow-sm'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email
          </button>
        </div>
      </div>

      <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-2.5">
        {channel === 'EMAIL' ? (
          <input
            type="email"
            required
            placeholder="you@example.com"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            className="input-field flex-1"
          />
        ) : (
          <input
            type="tel"
            placeholder="Optional WhatsApp number (+1 555 0100)"
            value={recipientPhone}
            onChange={(e) => setRecipientPhone(e.target.value)}
            className="input-field flex-1"
          />
        )}
        <button
          type="submit"
          disabled={submitting || photoIds.length === 0}
          className="btn-primary whitespace-nowrap"
          style={{ backgroundColor: accentColor }}
        >
          <Send className="w-3.5 h-3.5" />
          {submitting ? 'Creating pack...' : 'Create Pack'}
        </button>
      </form>

      {error && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
          {error}
        </p>
      )}

      {result && (
        <div className="surface-card p-4 space-y-3 text-xs">
          <p className="font-medium text-neutral-900 flex items-center justify-between gap-2 tabular-nums">
            <span>
              Pack ready ({result.photoCount} photo{result.photoCount === 1 ? '' : 's'})
            </span>
            <span className="badge-mono text-[10px] py-0">{result.status}</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {result.whatsappUrl && (
              <a
                href={result.whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-primary text-xs py-1.5 px-3"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Open in WhatsApp
              </a>
            )}
            {result.mailtoUrl && (
              <a href={result.mailtoUrl} className="btn-secondary text-xs py-1.5 px-3">
                <Mail className="w-3.5 h-3.5" />
                Open Mail App
              </a>
            )}
            <a
              href={packPath}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              View Pack Page
            </a>
            <button
              type="button"
              onClick={copyPackLink}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copied ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
