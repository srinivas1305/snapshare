import type { OccasionAnalyticsResponse } from '@snapshare/api-client';
import { formatBytes } from '@snapshare/shared';
import { Download, Eye, ScanFace, Share2, Users } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api';

interface AnalyticsPanelProps {
  analytics: OccasionAnalyticsResponse;
}

export default function AnalyticsPanel({ analytics }: AnalyticsPanelProps) {
  const maxDaily = Math.max(
    1,
    ...analytics.dailyActivity.map(
      (d) => d.galleryViews + d.photoViews + d.downloads + d.faceMatches + d.shares
    )
  );

  const stats = [
    { label: 'Gallery Views', value: analytics.galleryViews, icon: Eye },
    { label: 'Unique Guests', value: analytics.uniqueVisitors, icon: Users },
    { label: 'Face Matches', value: analytics.faceMatches, icon: ScanFace },
    { label: 'Downloads', value: analytics.downloads, icon: Download },
    { label: 'Shares / QR', value: analytics.shares + analytics.qrScans, icon: Share2 },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {stats.map(({ label, value, icon: Icon }) => (
          <div key={label} className="surface-card p-4 space-y-1.5">
            <div className="flex items-center justify-between text-neutral-400">
              <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
                {label}
              </span>
              <Icon className="w-3.5 h-3.5" />
            </div>
            <p className="text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <h3 className="text-sm font-display font-semibold text-neutral-900">7-Day Activity</h3>
            <span className="badge-mono tabular-nums">
              {formatBytes(analytics.totalStorageBytes)} catalog
            </span>
          </div>
          <div className="space-y-3">
            {analytics.dailyActivity.map((day) => {
              const total =
                day.galleryViews + day.photoViews + day.downloads + day.faceMatches + day.shares;
              const pct = Math.round((total / maxDaily) * 100);
              return (
                <div key={day.date} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono text-neutral-500 tabular-nums">
                    <span className="text-neutral-700">{day.date.slice(5)}</span>
                    <span>
                      {total} events ({day.downloads} dl · {day.faceMatches} match)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-stone-100 overflow-hidden">
                    <div
                      className="h-full bg-neutral-900 rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(pct, total > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <h3 className="text-sm font-display font-semibold text-neutral-900">
              Photographer Contributions
            </h3>
            <span className="badge-mono tabular-nums">
              {analytics.contributors.length} shooter
              {analytics.contributors.length === 1 ? '' : 's'}
            </span>
          </div>
          {analytics.contributors.length === 0 ? (
            <p className="text-xs text-neutral-400 py-4">No uploads yet.</p>
          ) : (
            <div className="divide-y divide-neutral-100">
              {analytics.contributors.map((c) => (
                <div key={c.userId} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-neutral-900 truncate">{c.name}</p>
                    <p className="text-[11px] text-neutral-400 font-mono truncate">{c.email}</p>
                  </div>
                  <div className="text-right font-mono text-neutral-700 tabular-nums shrink-0 pl-3">
                    <p>{c.photoCount} photos</p>
                    <p className="text-[11px] text-neutral-400">{formatBytes(c.totalBytes)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {analytics.topPhotos.length > 0 && (
        <div className="surface-card p-5 space-y-4">
          <h3 className="text-sm font-display font-semibold text-neutral-900">
            Top Engaged Photos
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {analytics.topPhotos.map((tp) => (
              <div
                key={tp.photoId}
                className="group border border-neutral-200/90 rounded-lg overflow-hidden bg-white hover:border-neutral-300 transition-colors"
              >
                <div className="aspect-square bg-stone-100 overflow-hidden">
                  <img
                    src={resolveMediaUrl(tp.thumbnailUrl, analytics.mediaToken)}
                    alt={tp.fileName}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    loading="lazy"
                  />
                </div>
                <div className="p-2.5 text-[11px] font-mono text-neutral-600 flex items-center justify-between gap-2 tabular-nums">
                  <span className="truncate max-w-[100px]">{tp.fileName}</span>
                  <span className="text-neutral-900 shrink-0">
                    {tp.views}v · {tp.downloads}d
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
