import { formatEventDate } from '@snapshare/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, ExternalLink, Image, Plus, Users, X } from 'lucide-react';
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

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="label">Studio Overview</span>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-neutral-900">
            Your Occasions
          </h1>
        </div>
        <Link to="/occasions/new" className="btn-primary">
          <Plus className="w-4 h-4" />
          New occasion
        </Link>
      </div>

      {pendingInvites.length > 0 && (
        <section className="border border-amber-200 bg-amber-50/60 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-display font-semibold text-neutral-900">
            Pending Collaboration Invitations ({pendingInvites.length})
          </h2>
          <div className="space-y-2">
            {pendingInvites.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-white border border-neutral-200 rounded px-3.5 py-2.5"
              >
                <div className="text-xs">
                  <p className="font-medium text-neutral-900">
                    {invite.occasionName}{' '}
                    <span className="font-mono text-neutral-400">({invite.role})</span>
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
                    className="btn-primary text-xs py-1 px-2.5"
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
                    className="btn-secondary text-xs py-1 px-2.5"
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
        <div className="text-sm text-neutral-500 font-mono py-12">Loading occasions...</div>
      ) : occasions.length === 0 ? (
        <div className="border border-neutral-200 rounded-xl p-10 text-center space-y-3 bg-neutral-50/50">
          <h2 className="text-base font-display font-semibold text-neutral-900">
            Create your first event gallery
          </h2>
          <p className="text-xs text-neutral-500 max-w-md mx-auto">
            Set up an occasion to get a unique QR code, upload photos in bulk, and enable guest
            face matching.
          </p>
          <div className="pt-1">
            <Link to="/occasions/new" className="btn-primary">
              <Plus className="w-4 h-4" />
              Create occasion
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {occasions.map((occ) => (
            <div
              key={occ.id}
              className="border border-neutral-200 rounded-xl p-5 bg-white flex flex-col justify-between gap-4 hover:border-neutral-400 transition-colors"
            >
              <div className="space-y-3">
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
                      <p className="text-xs text-neutral-500">{formatEventDate(occ.date)}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700 shrink-0">
                    {occ.role}
                  </span>
                </div>

                {occ.description && (
                  <p className="text-xs text-neutral-600 line-clamp-2">{occ.description}</p>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-neutral-500">
                  <span className="inline-flex items-center gap-1">
                    <Image className="w-3.5 h-3.5" />
                    {occ.photoCount} ({occ.faceProcessedCount} indexed)
                  </span>
                  {occ.collaboratorCount > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      {occ.collaboratorCount}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-neutral-100">
                <Link
                  to={`/gallery/${occ.accessCode}`}
                  className="text-xs font-mono text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1"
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
          ))}
        </div>
      )}
    </div>
  );
}
