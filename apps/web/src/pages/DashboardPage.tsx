import { formatEventDate } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, ExternalLink, Image, Plus, Sparkles, Users, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import BrandMark from '@/components/BrandMark';
import { api } from '@/lib/api';

export default function DashboardPage() {
  const queryClient = useQueryClient();

  const occasionsQuery = useQuery({
    queryKey: ['occasions'],
    queryFn: () => api.occasions.list(),
  });

  const invitesQuery = useQuery({
    queryKey: ['collaborations'],
    queryFn: () => api.collaborations.list(),
  });

  const respondMutation = useMutation({
    mutationFn: ({ collabId, action }: { collabId: string; action: 'accept' | 'decline' }) =>
      api.collaborations.respond(collabId, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['collaborations'] });
      void queryClient.invalidateQueries({ queryKey: ['occasions'] });
    },
  });

  const pendingInvites = (invitesQuery.data ?? []).filter((inv) => inv.status === 'PENDING');
  const occasions = occasionsQuery.data ?? [];

  const totalPhotos = occasions.reduce((sum, occ) => sum + occ.photoCount, 0);
  const totalIndexed = occasions.reduce((sum, occ) => sum + occ.faceProcessedCount, 0);
  const sharedCount = occasions.filter((occ) => !occ.isOwner || occ.collaboratorCount > 0).length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200/80 pb-6">
        <div className="space-y-1">
          <span className="section-kicker">Studio Overview</span>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900">
            Your Occasions
          </h1>
        </div>
        <Link to="/occasions/new" className="btn-primary">
          <Plus className="w-4 h-4" />
          New occasion
        </Link>
      </div>

      {!occasionsQuery.isLoading && occasions.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Active Occasions', value: occasions.length },
            { label: 'Catalog Photos', value: totalPhotos },
            { label: 'Faces Indexed', value: totalIndexed },
            { label: 'Shared Galleries', value: sharedCount },
          ].map((stat) => (
            <div key={stat.label} className="surface-card p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
                {stat.label}
              </p>
              <p className="text-2xl font-display font-bold text-neutral-900 mt-1 tabular-nums">
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {pendingInvites.length > 0 && (
        <section className="border border-amber-200/90 border-l-4 border-l-accent bg-amber-50/50 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-neutral-900">
              Pending Collaboration Invitations ({pendingInvites.length})
            </h2>
            <span className="badge-mono">Team access</span>
          </div>
          <div className="space-y-2">
            {pendingInvites.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-white border border-neutral-200/90 rounded-lg px-4 py-3"
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-medium text-neutral-900 flex items-center gap-2">
                    <span>{invite.occasionName}</span>
                    <span className="badge-mono text-[10px] py-0">{invite.role}</span>
                  </p>
                  <p className="text-neutral-500">
                    Invited by {invite.ownerName} · {formatEventDate(invite.occasionDate)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={respondMutation.isPending}
                    onClick={() => respondMutation.mutate({ collabId: invite.id, action: 'accept' })}
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={respondMutation.isPending}
                    onClick={() =>
                      respondMutation.mutate({ collabId: invite.id, action: 'decline' })
                    }
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    <X className="w-3.5 h-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {occasionsQuery.isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((slot) => (
            <div key={slot} className="surface-card p-5 space-y-4 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-stone-200/70" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 bg-stone-200/70 rounded w-3/4" />
                  <div className="h-3 bg-stone-100 rounded w-1/2" />
                </div>
              </div>
              <div className="h-2 bg-stone-100 rounded w-full" />
              <div className="h-8 bg-stone-100 rounded w-full" />
            </div>
          ))}
        </div>
      ) : occasions.length === 0 ? (
        <div className="surface-well p-12 text-center space-y-3">
          <div className="w-10 h-10 rounded-xl bg-white border border-neutral-200 mx-auto flex items-center justify-center text-neutral-700">
            <Sparkles className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-display font-semibold text-neutral-900">
            Create your first event gallery
          </h2>
          <p className="text-xs text-neutral-500 max-w-md mx-auto leading-relaxed">
            Set up an occasion to generate a unique venue QR code, upload photos in bulk, and enable
            private guest face matching.
          </p>
          <div className="pt-2">
            <Link to="/occasions/new" className="btn-primary">
              <Plus className="w-4 h-4" />
              Create occasion
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {occasions.map((occ) => {
            const indexPct =
              occ.photoCount > 0
                ? Math.round((occ.faceProcessedCount / occ.photoCount) * 100)
                : 0;
            return (
              <div
                key={occ.id}
                className="surface-card overflow-hidden flex flex-col justify-between hover:border-neutral-300 hover:shadow-sm transition-all duration-150"
              >
                <div className="h-1 w-full" style={{ backgroundColor: occ.accentColor }} />
                <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                  <div className="space-y-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <BrandMark
                          logoUrl={occ.logoUrl}
                          name={occ.brandName || occ.name}
                          accentColor={occ.accentColor}
                        />
                        <div className="min-w-0">
                          <h2 className="text-base font-display font-semibold text-neutral-900 truncate">
                            {occ.name}
                          </h2>
                          <p className="text-xs text-neutral-500 tabular-nums">
                            {formatEventDate(occ.date)}
                          </p>
                        </div>
                      </div>
                      <span className="badge-mono text-[10px] uppercase py-0 shrink-0">
                        {occ.role}
                      </span>
                    </div>

                    {occ.description && (
                      <p className="text-xs text-neutral-600 line-clamp-2 leading-relaxed">
                        {occ.description}
                      </p>
                    )}

                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-xs font-mono text-neutral-500 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Image className="w-3.5 h-3.5 text-neutral-400" />
                          {occ.photoCount} photos
                        </span>
                        <span>
                          {occ.faceProcessedCount} indexed ({indexPct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-stone-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-neutral-900 transition-all duration-300"
                          style={{ width: `${indexPct}%` }}
                        />
                      </div>
                      {occ.collaboratorCount > 0 && (
                        <p className="text-[11px] font-mono text-neutral-400 inline-flex items-center gap-1 pt-0.5 tabular-nums">
                          <Users className="w-3 h-3" />
                          {occ.collaboratorCount} collaborator
                          {occ.collaboratorCount === 1 ? '' : 's'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3.5 border-t border-neutral-100">
                    <Link
                      to={`/gallery/${occ.accessCode}`}
                      className="badge-mono hover:border-neutral-400 hover:text-neutral-900 transition-colors"
                    >
                      {occ.accessCode}
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    <Link to={`/occasions/${occ.id}`} className="btn-secondary text-xs py-1.5 px-3">
                      Manage
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
