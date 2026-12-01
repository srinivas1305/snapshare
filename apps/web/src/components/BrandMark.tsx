import { DEFAULT_ACCENT_COLOR, getInitials } from '@snapshare/shared';
import { resolveMediaUrl } from '@/lib/api';

interface BrandMarkProps {
  logoUrl?: string | null;
  name: string;
  accentColor?: string;
  size?: 'sm' | 'md' | 'lg';
}

export default function BrandMark({
  logoUrl,
  name,
  accentColor = DEFAULT_ACCENT_COLOR,
  size = 'md',
}: BrandMarkProps) {
  const src = logoUrl ? resolveMediaUrl(logoUrl) : '';
  const dims =
    size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-14 w-14 text-base' : 'h-10 w-10 text-sm';

  if (src) {
    return (
      <div
        className={`${dims} rounded-lg border border-neutral-200/90 bg-white overflow-hidden flex items-center justify-center p-1 shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]`}
      >
        <img src={src} alt={name} className="max-h-full max-w-full object-contain" />
      </div>
    );
  }

  return (
    <div
      className={`${dims} rounded-lg flex items-center justify-center font-mono font-semibold text-white shrink-0 ring-1 ring-inset ring-black/10`}
      style={{ backgroundColor: accentColor }}
    >
      {getInitials(name)}
    </div>
  );
}
