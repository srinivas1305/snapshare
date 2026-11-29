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
          <div key={label} className="border border-neutral-200 rounded-lg p-3.5 bg-white">
            <div className="flex items-center justify-between text-neutral-400 mb-1">
              <span className="text-[11px] font-medium uppercase tracking-wide">{label}</span>
              <Icon className="w-3.5 h-3.5" />
            </div>
            <p className="text-xl font-display font-semibold text-neutral-900 font-mono">
              {value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="border border-neutral-200 rounded-lg p-4 bg-white space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-neutral-900">7-Day Activity</h3>
            <span className="text-[11px] font-mono text-neutral-400">
              {formatBytes(analytics.totalStorageBytes)} catalog
            </span>
          </div>
          <div className="space-y-2">
            {analytics.dailyActivity.map((day) => {
              const total =
                day.galleryViews + day.photoViews + day.downloads + day.faceMatches + day.shares;
              const pct = Math.round((total / maxDaily) * 100);
              return (
                <div key={day.date} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500">
                    <span>{day.date.slice(5)}</span>
                    <span>
                      {total} events ({day.downloads} dl · {day.faceMatches} match)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-neutral-100 overflow-hidden">
                    <div
                      className="h-full bg-neutral-900 rounded-full transition-all"
                      style={{ width: `${Math.max(pct, total > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="border border-neutral-200 rounded-lg p-4 bg-white space-y-3">
          <h3 className="text-sm font-display font-semibold text-neutral-900">
            Photographer Contributions
          </h3>
          {analytics.contributors.length === 0 ? (
            <p className="text-xs text-neutral-400">No uploads yet.</p>
          ) : (
            <div className="divide-y divide-neutral-100">
              {analytics.contributors.map((c) => (
                <div key={c.userId} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-neutral-800">{c.name}</p>
                    <p className="text-[11px] text-neutral-400 font-mono">{c.email}</p>
                  </div>
                  <div className="text-right font-mono text-neutral-600">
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
        <div className="border border-neutral-200 rounded-lg p-4 bg-white space-y-3">
          <h3 className="text-sm font-display font-semibold text-neutral-900">Top Engaged Photos</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {analytics.topPhotos.map((tp) => (
              <div key={tp.photoId} className="border border-neutral-200 rounded overflow-hidden">
                <div className="aspect-square bg-neutral-100">
                  <img
                    src={resolveMediaUrl(tp.thumbnailUrl, analytics.mediaToken)}
                    alt={tp.fileName}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </div>
                <div className="p-2 text-[11px] font-mono text-neutral-600 flex justify-between">
                  <span className="truncate max-w-[90px]">{tp.fileName}</span>
                  <span>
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
