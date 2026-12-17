import type { SensitivityLevel } from '@snapshare/shared';
import type { TokenStorage } from './storage';
import { MemoryTokenStorage } from './storage';
import type {
  AuthTokenResponse,
  BatchUploadResponse,
  BulkDeleteResponse,
  CameraFtpConfigResponse,
  CameraFtpSetupInput,
  CameraFtpUpdateInput,
  CircleChatListResponse,
  CircleChatMessagePublic,
  CircleCreateInput,
  CircleDetailResponse,
  CircleInviteEmailInput,
  CircleInvitePreviewResponse,
  CircleInviteRotateResponse,
  CircleMemberPublic,
  CircleMemberRole,
  CircleNotificationPreferenceResponse,
  CircleSummary,
  CircleUpdateInput,
  CollaborationInviteItem,
  CollaboratorPublic,
  DeliveryCreateResponse,
  DeliveryPackResponse,
  EnqueueIndexResponse,
  EventType,
  FaceBoxInput,
  FaceMatchResponse,
  GalleryResponse,
  GroupChatListResponse,
  GroupChatMessagePublic,
  GroupGalleryResponse,
  GroupInvitePreviewResponse,
  GroupInviteRotateResponse,
  GroupMemberPublic,
  GroupMemberStatus,
  GroupNotificationPreferenceResponse,
  GroupNotificationPublic,
  GroupNotifyResponse,
  LocationResolveLinkResponse,
  LocationSuggestion,
  LocationSuggestOptions,
  LocationSuggestResponse,
  MyCirclesResponse,
  MyGroupSummary,
  NotificationListResponse,
  OccasionAnalyticsResponse,
  OccasionCreateInput,
  OccasionGroupManageResponse,
  OccasionPhotoListResponse,
  OccasionQrResponse,
  OccasionRsvpSummary,
  OccasionSummary,
  OccasionUpdateInput,
  UploadableFile,
  PhotoReactionSummary,
  PhotoReactionToggleResponse,
  PresignBatchResponse,
  SaveFacesResponse,
  ServerIndexStatusResponse,
  SmartAlbumPublic,
  UserPublic,
} from './types';

function appendFormFile(
  form: FormData,
  field: string,
  file: UploadableFile,
  fallbackName: string
): void {
  if (typeof file === 'object' && file !== null && 'uri' in file) {
    form.append(field, {
      uri: file.uri,
      name: file.name || fallbackName,
      type: file.type || 'image/jpeg',
    } as unknown as Blob);
    return;
  }
  form.append(field, file, fallbackName);
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export interface ApiClientConfig {
  /** Base origin (e.g. "http://localhost:8000" or "" when using a dev proxy). */
  baseUrl?: string;
  tokenStorage?: TokenStorage;
  visitorIdProvider?: () => string;
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
}

export class SnapShareApiClient {
  readonly baseUrl: string;
  readonly tokenStorage: TokenStorage;
  private readonly visitorIdProvider?: () => string;
  private readonly onUnauthorized?: () => void;
  private readonly fetchImpl: typeof fetch;
  private refreshPromise: Promise<string | null> | null = null;

  constructor(config: ApiClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? '').replace(/\/+$/, '');
    this.tokenStorage = config.tokenStorage ?? new MemoryTokenStorage();
    this.visitorIdProvider = config.visitorIdProvider;
    this.onUnauthorized = config.onUnauthorized;
    this.fetchImpl = config.fetchImpl ?? ((...args) => fetch(...args));
  }

  /** Resolve a relative API path (/api/v1/...) against the configured baseUrl. */
  resolveUrl(path: string | null | undefined): string {
    if (!path) return '';
    if (
      path.startsWith('http://') ||
      path.startsWith('https://') ||
      path.startsWith('data:') ||
      path.startsWith('blob:')
    ) {
      return path;
    }
    const clean = path.startsWith('/') ? path : `/${path}`;
    return `${this.baseUrl}${clean}`;
  }

  private async request<T>(
    path: string,
    options: RequestInit & { auth?: boolean; skipRefresh?: boolean } = {}
  ): Promise<T> {
    const resp = await this.rawFetch(path, options);
    if (!resp.ok) {
      const detail = await this.extractErrorDetail(resp);
      throw new ApiError(resp.status, detail);
    }
    if (resp.status === 204) {
      return undefined as T;
    }
    return (await resp.json()) as T;
  }

  private async rawFetch(
    path: string,
    options: RequestInit & { auth?: boolean; skipRefresh?: boolean } = {}
  ): Promise<Response> {
    const { auth = true, skipRefresh = false, headers: initHeaders, ...fetchOpts } = options;
    const headers = new Headers(initHeaders);

    if (auth) {
      const tokens = await this.tokenStorage.getTokens();
      if (tokens?.accessToken && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${tokens.accessToken}`);
      }
    }
    if (this.visitorIdProvider && !headers.has('X-Visitor-Id')) {
      const vid = this.visitorIdProvider();
      if (vid) headers.set('X-Visitor-Id', vid);
    }

    const url = this.resolveUrl(path.startsWith('/api') || path.startsWith('/health') ? path : `/api/v1${path}`);
    let resp = await this.fetchImpl(url, { ...fetchOpts, headers });

    if (resp.status === 401 && auth && !skipRefresh) {
      const freshAccess = await this.tryRefreshAccessToken();
      if (freshAccess) {
        const retryHeaders = new Headers(initHeaders);
        retryHeaders.set('Authorization', `Bearer ${freshAccess}`);
        resp = await this.fetchImpl(url, { ...fetchOpts, headers: retryHeaders });
      } else {
        await this.tokenStorage.clearTokens();
        this.onUnauthorized?.();
      }
    }

    return resp;
  }

  private async tryRefreshAccessToken(): Promise<string | null> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        const tokens = await this.tokenStorage.getTokens();
        if (!tokens?.refreshToken) return null;

        const url = this.resolveUrl('/api/v1/auth/refresh');
        const resp = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokens.refreshToken }),
        });
        if (!resp.ok) return null;
        const fresh = (await resp.json()) as AuthTokenResponse;
        await this.tokenStorage.setTokens({
          accessToken: fresh.accessToken,
          refreshToken: fresh.refreshToken,
        });
        return fresh.accessToken;
      } catch {
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  private async extractErrorDetail(resp: Response): Promise<string> {
    try {
      const body = (await resp.json()) as { detail?: string | Array<{ msg?: string }>; error?: string };
      if (typeof body.detail === 'string') return body.detail;
      if (Array.isArray(body.detail) && body.detail[0]?.msg) return body.detail[0].msg;
      if (body.error) return body.error;
    } catch {
      // Ignore parse failures
    }
    return `Request failed (${resp.status})`;
  }

  private jsonBody(data: unknown): RequestInit {
    return {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    };
  }

  readonly auth = {
    register: async (input: {
      name: string;
      email: string;
      password: string;
    }): Promise<AuthTokenResponse> => {
      const data = await this.request<AuthTokenResponse>('/auth/register', {
        method: 'POST',
        auth: false,
        ...this.jsonBody(input),
      });
      await this.tokenStorage.setTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      });
      return data;
    },

    login: async (input: { email: string; password: string }): Promise<AuthTokenResponse> => {
      const data = await this.request<AuthTokenResponse>('/auth/login', {
        method: 'POST',
        auth: false,
        ...this.jsonBody(input),
      });
      await this.tokenStorage.setTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      });
      return data;
    },

    me: (): Promise<UserPublic> => this.request<UserPublic>('/auth/me'),

    deleteAccount: async (password: string): Promise<{ deleted: boolean }> => {
      const res = await this.request<{ deleted: boolean }>('/auth/me', {
        method: 'DELETE',
        ...this.jsonBody({ password }),
      });
      await this.tokenStorage.clearTokens();
      return res;
    },

    logout: async (): Promise<void> => {
      await this.tokenStorage.clearTokens();
    },
  };

  readonly locations = {
    suggest: (
      query: string,
      limitOrOptions: number | LocationSuggestOptions = 6
    ): Promise<LocationSuggestResponse> => {
      const opts: LocationSuggestOptions =
        typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : limitOrOptions;
      const params = new URLSearchParams({
        q: query,
        limit: String(opts.limit ?? 6),
      });
      if (typeof opts.lat === 'number' && typeof opts.lng === 'number') {
        params.set('lat', opts.lat.toFixed(6));
        params.set('lng', opts.lng.toFixed(6));
      }
      if (opts.countryCode && opts.countryCode.trim().length === 2) {
        params.set('countryCode', opts.countryCode.trim().toLowerCase());
      }
      if (opts.lang && opts.lang.trim()) {
        params.set('lang', opts.lang.trim());
      }
      return this.request<LocationSuggestResponse>(`/locations/suggest?${params.toString()}`);
    },

    reverse: (lat: number, lng: number, lang = 'en'): Promise<LocationSuggestion> => {
      const params = new URLSearchParams({
        lat: lat.toFixed(6),
        lng: lng.toFixed(6),
        lang,
      });
      return this.request<LocationSuggestion>(`/locations/reverse?${params.toString()}`);
    },

    resolveLink: (urlOrCoords: string, lang = 'en'): Promise<LocationResolveLinkResponse> =>
      this.request<LocationResolveLinkResponse>('/locations/resolve-link', {
        method: 'POST',
        ...this.jsonBody({ urlOrCoords, lang }),
      }),
  };

  readonly occasions = {
    list: (): Promise<OccasionSummary[]> => this.request<OccasionSummary[]>('/occasions'),

    create: (input: OccasionCreateInput): Promise<OccasionSummary> =>
      this.request<OccasionSummary>('/occasions', {
        method: 'POST',
        ...this.jsonBody(input),
      }),

    get: (occasionId: string): Promise<OccasionSummary> =>
      this.request<OccasionSummary>(`/occasions/${occasionId}`),

    update: (occasionId: string, input: OccasionUpdateInput): Promise<OccasionSummary> =>
      this.request<OccasionSummary>(`/occasions/${occasionId}`, {
        method: 'PATCH',
        ...this.jsonBody(input),
      }),

    remove: (occasionId: string): Promise<{ deleted: boolean }> =>
      this.request<{ deleted: boolean }>(`/occasions/${occasionId}`, { method: 'DELETE' }),

    getRsvps: (occasionId: string): Promise<OccasionRsvpSummary> =>
      this.request<OccasionRsvpSummary>(`/occasions/${occasionId}/rsvps`),

    respondRsvp: (
      occasionId: string,
      status: 'ACCEPTED' | 'DECLINED',
      note?: string | null
    ): Promise<OccasionRsvpSummary> =>
      this.request<OccasionRsvpSummary>(`/occasions/${occasionId}/rsvp`, {
        method: 'POST',
        ...this.jsonBody({ status, note: note ?? null }),
      }),

    qr: (occasionId: string, baseUrl?: string): Promise<OccasionQrResponse> => {
      const suffix = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<OccasionQrResponse>(`/occasions/${occasionId}/qr${suffix}`);
    },

    uploadLogo: (
      occasionId: string,
      file: UploadableFile,
      fileName = 'logo.png'
    ): Promise<{ logoUrl: string }> => {
      const form = new FormData();
      appendFormFile(form, 'file', file, fileName);
      return this.request<{ logoUrl: string }>(`/occasions/${occasionId}/logo`, {
        method: 'POST',
        body: form,
      });
    },

    deleteLogo: (occasionId: string): Promise<{ removed: boolean }> =>
      this.request<{ removed: boolean }>(`/occasions/${occasionId}/logo`, { method: 'DELETE' }),

    listCollaborators: (occasionId: string): Promise<CollaboratorPublic[]> =>
      this.request<CollaboratorPublic[]>(`/occasions/${occasionId}/collaborators`),

    inviteCollaborator: (
      occasionId: string,
      input: { email: string; role?: 'EDITOR' | 'OWNER' }
    ): Promise<CollaboratorPublic> =>
      this.request<CollaboratorPublic>(`/occasions/${occasionId}/collaborators`, {
        method: 'POST',
        ...this.jsonBody(input),
      }),

    removeCollaborator: (occasionId: string, collabId: string): Promise<{ removed: boolean }> =>
      this.request<{ removed: boolean }>(`/occasions/${occasionId}/collaborators/${collabId}`, {
        method: 'DELETE',
      }),

    getFtpConfig: (occasionId: string): Promise<CameraFtpConfigResponse> =>
      this.request<CameraFtpConfigResponse>(`/occasions/${occasionId}/ftp`),

    setupFtp: (
      occasionId: string,
      input: CameraFtpSetupInput = {}
    ): Promise<CameraFtpConfigResponse> =>
      this.request<CameraFtpConfigResponse>(`/occasions/${occasionId}/ftp`, {
        method: 'POST',
        ...this.jsonBody(input),
      }),

    updateFtp: (
      occasionId: string,
      input: CameraFtpUpdateInput
    ): Promise<CameraFtpConfigResponse> =>
      this.request<CameraFtpConfigResponse>(`/occasions/${occasionId}/ftp`, {
        method: 'PATCH',
        ...this.jsonBody(input),
      }),

    rotateFtpPassword: (occasionId: string): Promise<CameraFtpConfigResponse> =>
      this.request<CameraFtpConfigResponse>(`/occasions/${occasionId}/ftp/rotate`, {
        method: 'POST',
      }),
  };

  readonly collaborations = {
    list: (): Promise<CollaborationInviteItem[]> =>
      this.request<CollaborationInviteItem[]>('/collaborations'),

    respond: (
      collabId: string,
      action: 'accept' | 'decline'
    ): Promise<CollaborationInviteItem> =>
      this.request<CollaborationInviteItem>(`/collaborations/${collabId}`, {
        method: 'PATCH',
        ...this.jsonBody({ action }),
      }),
  };

  readonly photos = {
    list: (
      occasionId: string,
      params?: { faceProcessed?: boolean; limit?: number; offset?: number }
    ): Promise<OccasionPhotoListResponse> => {
      const qs = new URLSearchParams();
      if (params?.faceProcessed !== undefined) {
        qs.set('faceProcessed', String(params.faceProcessed));
      }
      if (params?.limit !== undefined) qs.set('limit', String(params.limit));
      if (params?.offset !== undefined) qs.set('offset', String(params.offset));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.request<OccasionPhotoListResponse>(`/occasions/${occasionId}/photos${suffix}`);
    },

    uploadMultipart: (
      occasionId: string,
      files: Array<{ file: UploadableFile; fileName: string }>,
      options?: { autoIndex?: boolean }
    ): Promise<BatchUploadResponse> => {
      const form = new FormData();
      for (const item of files) {
        appendFormFile(form, 'files', item.file, item.fileName);
      }
      const suffix = options?.autoIndex ? '?autoIndex=true' : '';
      return this.request<BatchUploadResponse>(`/occasions/${occasionId}/photos${suffix}`, {
        method: 'POST',
        body: form,
      });
    },

    presignUploads: (
      occasionId: string,
      files: Array<{ fileName: string; contentType: string; fileSize: number }>
    ): Promise<PresignBatchResponse> =>
      this.request<PresignBatchResponse>(`/occasions/${occasionId}/uploads/presign`, {
        method: 'POST',
        ...this.jsonBody({ files }),
      }),

    completeUploads: (
      occasionId: string,
      items: Array<{ key: string; fileName: string; contentType: string }>,
      options?: { autoIndex?: boolean }
    ): Promise<BatchUploadResponse> => {
      const suffix = options?.autoIndex ? '?autoIndex=true' : '';
      return this.request<BatchUploadResponse>(
        `/occasions/${occasionId}/uploads/complete${suffix}`,
        {
          method: 'POST',
          ...this.jsonBody({ items }),
        }
      );
    },

    deleteSingle: (photoId: string): Promise<{ deleted: boolean; id: string }> =>
      this.request<{ deleted: boolean; id: string }>(`/photos/${photoId}`, {
        method: 'DELETE',
      }),

    bulkDelete: (photoIds: string[]): Promise<BulkDeleteResponse> =>
      this.request<BulkDeleteResponse>('/photos/bulk-delete', {
        method: 'POST',
        ...this.jsonBody({ photoIds }),
      }),

    getReactions: (
      photoId: string,
      options?: { token?: string | null; useAuth?: boolean }
    ): Promise<PhotoReactionSummary> => {
      const suffix = options?.token ? `?token=${encodeURIComponent(options.token)}` : '';
      return this.request<PhotoReactionSummary>(`/photos/${photoId}/reactions${suffix}`, {
        auth: options?.useAuth ?? true,
      });
    },

    toggleReaction: (
      photoId: string,
      input: { emoji: string; token?: string | null },
      useAuth = true
    ): Promise<PhotoReactionToggleResponse> =>
      this.request<PhotoReactionToggleResponse>(`/photos/${photoId}/reactions`, {
        method: 'POST',
        auth: useAuth,
        ...this.jsonBody(input),
      }),
  };

  readonly faces = {
    saveForPhoto: (
      photoId: string,
      faces: FaceBoxInput[],
      replace = true
    ): Promise<SaveFacesResponse> =>
      this.request<SaveFacesResponse>(`/photos/${photoId}/faces`, {
        method: 'POST',
        ...this.jsonBody({ faces, replace }),
      }),

    clearForPhoto: (photoId: string): Promise<{ reset: boolean; photoId: string }> =>
      this.request<{ reset: boolean; photoId: string }>(`/photos/${photoId}/faces`, {
        method: 'DELETE',
      }),

    matchGuestSelfie: (input: {
      accessCode: string;
      descriptor: number[];
      sensitivity?: SensitivityLevel;
      useAuth?: boolean;
    }): Promise<FaceMatchResponse> =>
      this.request<FaceMatchResponse>('/face/match', {
        method: 'POST',
        auth: input.useAuth ?? false,
        ...this.jsonBody({
          accessCode: input.accessCode,
          descriptor: input.descriptor,
          sensitivity: input.sensitivity,
        }),
      }),

    matchGuestSelfieImage: (input: {
      accessCode: string;
      file: UploadableFile;
      fileName?: string;
      sensitivity?: SensitivityLevel;
      useAuth?: boolean;
    }): Promise<FaceMatchResponse> => {
      const form = new FormData();
      form.append('accessCode', input.accessCode);
      form.append('sensitivity', input.sensitivity ?? 'balanced');
      appendFormFile(form, 'file', input.file, input.fileName ?? 'selfie.jpg');
      return this.request<FaceMatchResponse>('/face/match-image', {
        method: 'POST',
        auth: input.useAuth ?? false,
        body: form,
      });
    },

    enqueueServerIndex: (
      occasionId: string,
      input: { photoIds?: string[]; reindexAll?: boolean } = {}
    ): Promise<EnqueueIndexResponse> =>
      this.request<EnqueueIndexResponse>(`/occasions/${occasionId}/index`, {
        method: 'POST',
        ...this.jsonBody(input),
      }),

    getIndexStatus: (occasionId: string): Promise<ServerIndexStatusResponse> =>
      this.request<ServerIndexStatusResponse>(`/occasions/${occasionId}/index/status`),

    getIndexStreamUrl: (occasionId: string, mediaToken: string): string =>
      this.resolveUrl(
        `/api/v1/occasions/${occasionId}/index/stream?token=${encodeURIComponent(mediaToken)}`
      ),
  };

  readonly albums = {
    list: (occasionId: string): Promise<SmartAlbumPublic[]> =>
      this.request<SmartAlbumPublic[]>(`/occasions/${occasionId}/albums`),

    generate: (occasionId: string): Promise<SmartAlbumPublic[]> =>
      this.request<SmartAlbumPublic[]>(`/occasions/${occasionId}/albums`, {
        method: 'POST',
      }),

    rename: (occasionId: string, albumId: string, name: string): Promise<SmartAlbumPublic> =>
      this.request<SmartAlbumPublic>(`/occasions/${occasionId}/albums`, {
        method: 'PATCH',
        ...this.jsonBody({ albumId, name }),
      }),
  };

  readonly gallery = {
    get: (
      accessCode: string,
      params?: { mode?: 'slideshow'; since?: string; auth?: boolean }
    ): Promise<GalleryResponse> => {
      const qs = new URLSearchParams();
      if (params?.mode) qs.set('mode', params.mode);
      if (params?.since) qs.set('since', params.since);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.request<GalleryResponse>(`/gallery/${accessCode}${suffix}`, {
        auth: params?.auth ?? false,
      });
    },

    download: async (
      accessCode: string,
      input: { photoIds: string[]; token?: string | null },
      useAuth = false
    ): Promise<{ blob: Blob; fileName: string; contentType: string }> => {
      const resp = await this.rawFetch(`/gallery/${accessCode}/download`, {
        method: 'POST',
        auth: useAuth,
        ...this.jsonBody(input),
      });
      if (!resp.ok) {
        throw new ApiError(resp.status, await this.extractErrorDetail(resp));
      }
      const disposition = resp.headers.get('content-disposition') ?? '';
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const fileName = match?.[1] ?? (input.photoIds.length > 1 ? 'snapshare-photos.zip' : 'photo.jpg');
      return {
        blob: await resp.blob(),
        fileName,
        contentType: resp.headers.get('content-type') ?? 'application/octet-stream',
      };
    },

    recordEvent: (
      accessCode: string,
      input: { eventType: EventType; photoId?: string }
    ): Promise<{ recorded: boolean; id: string }> =>
      this.request<{ recorded: boolean; id: string }>(`/gallery/${accessCode}/events`, {
        method: 'POST',
        auth: false,
        ...this.jsonBody(input),
      }),
  };

  readonly delivery = {
    create: (
      accessCode: string,
      input: {
        channel: 'EMAIL' | 'WHATSAPP';
        recipientEmail?: string;
        recipientPhone?: string;
        photoIds: string[];
        token?: string | null;
      },
      useAuth = false
    ): Promise<DeliveryCreateResponse> =>
      this.request<DeliveryCreateResponse>(`/gallery/${accessCode}/deliver`, {
        method: 'POST',
        auth: useAuth,
        ...this.jsonBody(input),
      }),

    getPack: (deliveryId: string): Promise<DeliveryPackResponse> =>
      this.request<DeliveryPackResponse>(`/delivery/${deliveryId}`, { auth: false }),
  };

  readonly analytics = {
    get: (occasionId: string): Promise<OccasionAnalyticsResponse> =>
      this.request<OccasionAnalyticsResponse>(`/occasions/${occasionId}/analytics`),
  };

  readonly groups = {
    getInvitePreview: (inviteCode: string): Promise<GroupInvitePreviewResponse> =>
      this.request<GroupInvitePreviewResponse>(`/groups/invite/${encodeURIComponent(inviteCode)}`),

    requestToJoin: (
      inviteCode: string,
      input: { name?: string; note?: string } = {}
    ): Promise<GroupMemberPublic> =>
      this.request<GroupMemberPublic>(`/groups/invite/${encodeURIComponent(inviteCode)}/request`, {
        method: 'POST',
        ...this.jsonBody(input),
      }),

    listMine: (): Promise<MyGroupSummary[]> => this.request<MyGroupSummary[]>('/groups/mine'),

    getGallery: (occasionId: string): Promise<GroupGalleryResponse> =>
      this.request<GroupGalleryResponse>(`/groups/${occasionId}/gallery`),

    manage: (
      occasionId: string,
      params?: { search?: string; status?: GroupMemberStatus; baseUrl?: string }
    ): Promise<OccasionGroupManageResponse> => {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.status) qs.set('status', params.status);
      if (params?.baseUrl) qs.set('baseUrl', params.baseUrl);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.request<OccasionGroupManageResponse>(`/occasions/${occasionId}/group${suffix}`);
    },

    rotateInvite: (occasionId: string, baseUrl?: string): Promise<GroupInviteRotateResponse> => {
      const suffix = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<GroupInviteRotateResponse>(
        `/occasions/${occasionId}/group/rotate${suffix}`,
        { method: 'POST' }
      );
    },

    reviewRequest: (
      occasionId: string,
      memberId: string,
      action: 'approve' | 'decline'
    ): Promise<GroupMemberPublic> =>
      this.request<GroupMemberPublic>(`/occasions/${occasionId}/group/requests/${memberId}`, {
        method: 'PATCH',
        ...this.jsonBody({ action }),
      }),

    removeMember: (occasionId: string, memberId: string): Promise<{ removed: boolean }> =>
      this.request<{ removed: boolean }>(`/occasions/${occasionId}/group/members/${memberId}`, {
        method: 'DELETE',
      }),

    notify: (
      occasionId: string,
      input: { message?: string | null } = {},
      baseUrl?: string
    ): Promise<GroupNotifyResponse> => {
      const suffix = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<GroupNotifyResponse>(`/occasions/${occasionId}/group/notify${suffix}`, {
        method: 'POST',
        ...this.jsonBody(input),
      });
    },

    listMessages: (
      occasionId: string,
      params?: { since?: string; limit?: number }
    ): Promise<GroupChatListResponse> => {
      const qs = new URLSearchParams();
      if (params?.since) qs.set('since', params.since);
      if (params?.limit !== undefined) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.request<GroupChatListResponse>(`/groups/${occasionId}/messages${suffix}`);
    },

    postMessage: (occasionId: string, body: string): Promise<GroupChatMessagePublic> =>
      this.request<GroupChatMessagePublic>(`/groups/${occasionId}/messages`, {
        method: 'POST',
        ...this.jsonBody({ body }),
      }),

    deleteMessage: (
      occasionId: string,
      messageId: string
    ): Promise<{ deleted: boolean; id: string }> =>
      this.request<{ deleted: boolean; id: string }>(
        `/groups/${occasionId}/messages/${messageId}`,
        { method: 'DELETE' }
      ),

    getNotificationPreference: (occasionId: string): Promise<GroupNotificationPreferenceResponse> =>
      this.request<GroupNotificationPreferenceResponse>(
        `/groups/${occasionId}/notifications/preference`
      ),

    setNotificationPreference: (
      occasionId: string,
      muted: boolean
    ): Promise<GroupNotificationPreferenceResponse> =>
      this.request<GroupNotificationPreferenceResponse>(
        `/groups/${occasionId}/notifications/preference`,
        {
          method: 'PUT',
          ...this.jsonBody({ muted }),
        }
      ),
  };

  readonly notifications = {
    list: (limit = 30): Promise<NotificationListResponse> =>
      this.request<NotificationListResponse>(`/notifications?limit=${limit}`),

    markRead: (notificationId: string): Promise<GroupNotificationPublic> =>
      this.request<GroupNotificationPublic>(`/notifications/${notificationId}/read`, {
        method: 'PATCH',
      }),

    markAllRead: (): Promise<{ markedRead: number }> =>
      this.request<{ markedRead: number }>('/notifications/read-all', { method: 'POST' }),
  };

  readonly circles = {
    list: (baseUrl?: string): Promise<MyCirclesResponse> => {
      const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<MyCirclesResponse>(`/circles${qs}`);
    },

    create: (input: CircleCreateInput, baseUrl?: string): Promise<CircleDetailResponse> => {
      const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<CircleDetailResponse>(`/circles${qs}`, {
        method: 'POST',
        ...this.jsonBody(input),
      });
    },

    get: (circleId: string, baseUrl?: string): Promise<CircleDetailResponse> => {
      const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<CircleDetailResponse>(`/circles/${circleId}${qs}`);
    },

    update: (
      circleId: string,
      input: CircleUpdateInput,
      baseUrl?: string
    ): Promise<CircleSummary> => {
      const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<CircleSummary>(`/circles/${circleId}${qs}`, {
        method: 'PATCH',
        ...this.jsonBody(input),
      });
    },

    remove: (circleId: string): Promise<{ deleted: boolean }> =>
      this.request<{ deleted: boolean }>(`/circles/${circleId}`, { method: 'DELETE' }),

    inviteEmail: (
      circleId: string,
      input: CircleInviteEmailInput
    ): Promise<CircleMemberPublic> =>
      this.request<CircleMemberPublic>(`/circles/${circleId}/invite`, {
        method: 'POST',
        ...this.jsonBody(input),
      }),

    respondInvitation: (
      membershipId: string,
      action: 'accept' | 'decline',
      name?: string,
      baseUrl?: string
    ): Promise<CircleSummary> => {
      const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<CircleSummary>(`/circles/invitations/${membershipId}/respond${qs}`, {
        method: 'POST',
        ...this.jsonBody({ action, name }),
      });
    },

    previewInvite: (inviteCode: string): Promise<CircleInvitePreviewResponse> =>
      this.request<CircleInvitePreviewResponse>(`/circles/invite/${inviteCode}`),

    requestJoin: (
      inviteCode: string,
      input?: { name?: string; note?: string }
    ): Promise<CircleMemberPublic> =>
      this.request<CircleMemberPublic>(`/circles/invite/${inviteCode}/request`, {
        method: 'POST',
        ...this.jsonBody(input ?? {}),
      }),

    reviewRequest: (
      circleId: string,
      memberId: string,
      action: 'approve' | 'decline',
      role?: CircleMemberRole
    ): Promise<CircleMemberPublic> =>
      this.request<CircleMemberPublic>(`/circles/${circleId}/requests/${memberId}`, {
        method: 'POST',
        ...this.jsonBody(role ? { action, role } : { action }),
      }),

    removeMember: (circleId: string, memberId: string): Promise<{ removed: boolean }> =>
      this.request<{ removed: boolean }>(`/circles/${circleId}/members/${memberId}`, {
        method: 'DELETE',
      }),

    rotateInvite: (circleId: string, baseUrl?: string): Promise<CircleInviteRotateResponse> => {
      const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      return this.request<CircleInviteRotateResponse>(`/circles/${circleId}/rotate-invite${qs}`, {
        method: 'POST',
      });
    },

    listMessages: (
      circleId: string,
      params?: { since?: string; limit?: number }
    ): Promise<CircleChatListResponse> => {
      const qs = new URLSearchParams();
      if (params?.since) qs.set('since', params.since);
      if (params?.limit !== undefined) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.request<CircleChatListResponse>(`/circles/${circleId}/messages${suffix}`);
    },

    postMessage: (circleId: string, body: string): Promise<CircleChatMessagePublic> =>
      this.request<CircleChatMessagePublic>(`/circles/${circleId}/messages`, {
        method: 'POST',
        ...this.jsonBody({ body }),
      }),

    deleteMessage: (
      circleId: string,
      messageId: string
    ): Promise<{ deleted: boolean; id: string }> =>
      this.request<{ deleted: boolean; id: string }>(
        `/circles/${circleId}/messages/${messageId}`,
        { method: 'DELETE' }
      ),

    getNotificationPreference: (
      circleId: string
    ): Promise<CircleNotificationPreferenceResponse> =>
      this.request<CircleNotificationPreferenceResponse>(
        `/circles/${circleId}/notifications/preference`
      ),

    setNotificationPreference: (
      circleId: string,
      muted: boolean
    ): Promise<CircleNotificationPreferenceResponse> =>
      this.request<CircleNotificationPreferenceResponse>(
        `/circles/${circleId}/notifications/preference`,
        {
          method: 'PUT',
          ...this.jsonBody({ muted }),
        }
      ),
  };
}
