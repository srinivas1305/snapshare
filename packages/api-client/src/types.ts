import type { SensitivityLevel } from '@snapshare/shared';

export interface NativeFileAsset {
  uri: string;
  name?: string;
  type?: string;
}

export type UploadableFile = Blob | NativeFileAsset;

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface AuthTokenResponse {
  user: UserPublic;
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}

export interface LocationSuggestion {
  name: string;
  address: string;
  lat: number;
  lng: number;
  placeId: string | null;
  mapsUrl: string;
  source: string;
  category?: string | null;
  distanceKm?: number | null;
}

export interface LocationSuggestOptions {
  limit?: number;
  lat?: number | null;
  lng?: number | null;
  countryCode?: string | null;
  lang?: string;
}

export interface LocationSuggestResponse {
  provider?: string;
  suggestions: LocationSuggestion[];
}

export interface LocationResolveLinkResponse {
  suggestion: LocationSuggestion | null;
  resolvedFrom: string;
}

export interface OccasionSummary {
  id: string;
  name: string;
  description: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  venueMapUrl?: string | null;
  date: string;
  durationDays?: number | null;
  expiresAt?: string | null;
  isExpired?: boolean;
  notificationAt?: string | null;
  notificationMessage?: string | null;
  notificationSentAt?: string | null;
  accessCode: string;
  groupInviteCode?: string | null;
  isActive: boolean;
  brandName: string | null;
  accentColor: string;
  logoUrl: string | null;
  photographerBio: string | null;
  slideshowEnabled: boolean;
  slideshowInterval: number;
  circleId?: string | null;
  circleName?: string | null;
  groupRestricted?: boolean;
  userId: string;
  role: 'OWNER' | 'EDITOR';
  isOwner: boolean;
  photoCount: number;
  faceProcessedCount: number;
  collaboratorCount: number;
  pendingGroupRequestCount?: number;
  previewThumbnailUrls?: string[];
  mediaToken?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OccasionCreateInput {
  name: string;
  description?: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  date: string;
  durationDays?: number | null;
  notificationAt?: string | null;
  notificationMessage?: string | null;
  brandName?: string | null;
  accentColor?: string;
  photographerBio?: string | null;
  slideshowEnabled?: boolean;
  slideshowInterval?: number;
  circleId?: string | null;
}

export interface OccasionUpdateInput {
  name?: string;
  description?: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  date?: string;
  durationDays?: number | null;
  notificationAt?: string | null;
  notificationMessage?: string | null;
  isActive?: boolean;
  brandName?: string | null;
  accentColor?: string;
  photographerBio?: string | null;
  slideshowEnabled?: boolean;
  slideshowInterval?: number;
}

export interface OccasionQrResponse {
  accessCode: string;
  guestUrl: string;
  qrDataUrl: string;
}

export interface CameraFtpSetupInput {
  enabled?: boolean;
  autoIndex?: boolean;
  ignoreRawFiles?: boolean;
  rotatePassword?: boolean;
}

export interface CameraFtpUpdateInput {
  enabled?: boolean;
  autoIndex?: boolean;
  ignoreRawFiles?: boolean;
}

export interface CameraFtpConfigResponse {
  configured: boolean;
  occasionId: string;
  enabled: boolean;
  autoIndex: boolean;
  ignoreRawFiles: boolean;
  host: string;
  port: number;
  ftpEnabled: boolean;
  serverRunning: boolean;
  tlsSupported: boolean;
  username: string | null;
  password: string | null;
  ftpUrl: string | null;
  ingestPushUrl: string;
  uploadedCount: number;
  rawSkippedCount: number;
  failedCount: number;
  lastFileName: string | null;
  lastUploadAt: string | null;
}

export interface CollaboratorPublic {
  id: string;
  occasionId: string;
  userId: string | null;
  invitedEmail: string;
  role: string;
  status: string;
  userName: string | null;
  createdAt: string;
}

export interface CollaborationInviteItem {
  id: string;
  occasionId: string;
  occasionName: string;
  occasionDate: string;
  accessCode: string;
  ownerName: string;
  ownerEmail: string;
  role: string;
  status: string;
  createdAt: string;
}

export interface PhotoFaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PhotoReactionCount {
  emoji: string;
  count: number;
  reacted: boolean;
}

export interface PhotoReactorPublic {
  name: string;
  emojis: string[];
  reactedAt: string;
}

export interface PhotoReactionSummary {
  totalCount: number;
  peopleCount?: number;
  likePeopleCount?: number;
  counts: PhotoReactionCount[];
  reactors?: PhotoReactorPublic[];
}

export interface PhotoReactionToggleResponse {
  photoId: string;
  occasionId: string;
  emoji: string;
  added: boolean;
  summary: PhotoReactionSummary;
}

export interface PhotoPublic {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  width: number | null;
  height: number | null;
  faceProcessed: boolean;
  faceCount: number;
  faces?: PhotoFaceBox[];
  occasionId: string;
  uploadedById: string;
  thumbnailUrl: string;
  serveUrl: string;
  createdAt: string;
  reactionSummary?: PhotoReactionSummary;
}

export interface OccasionPhotoListResponse {
  photos: PhotoPublic[];
  total: number;
  indexedCount: number;
  unindexedCount: number;
  mediaToken?: string | null;
}

export interface UploadErrorItem {
  fileName: string;
  error: string;
}

export interface BatchUploadResponse {
  uploaded: PhotoPublic[];
  errors: UploadErrorItem[];
  mediaToken?: string | null;
}

export interface PresignTarget {
  fileName: string;
  key: string;
  uploadUrl: string;
  method: string;
  headers: Record<string, string>;
  expiresIn: number;
}

export interface PresignBatchResponse {
  targets: PresignTarget[];
}

export interface BulkDeleteResponse {
  deletedCount: number;
  deletedIds: string[];
}

export interface FaceBoxInput {
  descriptor: number[];
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SaveFacesResponse {
  photoId: string;
  faceProcessed: boolean;
  savedCount: number;
}

export interface MatchedFaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MatchedPhotoItem {
  id: string;
  fileName: string;
  width: number | null;
  height: number | null;
  distance: number;
  confidence: number;
  matchedFace?: MatchedFaceBox | null;
  thumbnailUrl: string;
  serveUrl: string;
  createdAt: string;
  reactionSummary?: PhotoReactionSummary;
}

export interface FaceMatchResponse {
  occasionId: string;
  sensitivity: SensitivityLevel;
  threshold: number;
  matchToken: string;
  indexedPhotoCount: number;
  totalPhotoCount: number;
  matches: MatchedPhotoItem[];
}

export interface SmartAlbumPublic {
  id: string;
  occasionId: string;
  name: string;
  type: string;
  coverPhotoId: string | null;
  coverUrl: string | null;
  faceBox?: MatchedFaceBox | null;
  faceBoxesByPhoto?: Record<string, MatchedFaceBox>;
  confidenceByPhoto?: Record<string, number>;
  photoCount: number;
  photoIds: string[];
  createdAt: string;
}

export interface GalleryPhotoItem {
  id: string;
  fileName: string;
  width: number | null;
  height: number | null;
  thumbnailUrl: string;
  serveUrl: string;
  createdAt: string;
  reactionSummary?: PhotoReactionSummary;
}

export interface GalleryResponse {
  id: string;
  name: string;
  description: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  venueMapUrl?: string | null;
  date: string;
  durationDays?: number | null;
  expiresAt?: string | null;
  accessCode: string;
  isActive: boolean;
  brandName: string | null;
  accentColor: string;
  logoUrl: string | null;
  photographerBio: string | null;
  slideshowEnabled: boolean;
  slideshowInterval: number;
  circleId?: string | null;
  circleName?: string | null;
  groupRestricted?: boolean;
  photoCount: number;
  faceProcessedCount: number;
  slideshowToken: string | null;
  photos: GalleryPhotoItem[];
}

export type EventType =
  | 'GALLERY_VIEW'
  | 'PHOTO_VIEW'
  | 'DOWNLOAD'
  | 'FACE_MATCH'
  | 'QR_SCAN'
  | 'SHARE'
  | 'DELIVERY';

export interface DeliveryCreateResponse {
  deliveryId: string;
  channel: 'EMAIL' | 'WHATSAPP';
  status: string;
  photoCount: number;
  deliveryUrl: string;
  deliveryToken: string;
  whatsappUrl: string | null;
  mailtoUrl: string | null;
}

export interface DeliveryPackResponse {
  id: string;
  channel: string;
  status: string;
  createdAt: string;
  sentAt: string | null;
  accessToken: string;
  occasion: {
    id: string;
    name: string;
    date: string;
    accessCode: string;
    brandName: string | null;
    accentColor: string;
    logoUrl: string | null;
    photographerBio: string | null;
  };
  photos: Array<{
    id: string;
    fileName: string;
    width: number | null;
    height: number | null;
    thumbnailUrl: string;
    serveUrl: string;
  }>;
}

export interface OccasionAnalyticsResponse {
  occasionId: string;
  occasionName: string;
  mediaToken?: string | null;
  totalPhotos: number;
  indexedPhotos: number;
  totalFaces: number;
  totalStorageBytes: number;
  smartAlbumCount: number;
  deliveryCount: number;
  uniqueVisitors: number;
  galleryViews: number;
  photoViews: number;
  downloads: number;
  faceMatches: number;
  qrScans: number;
  shares: number;
  dailyActivity: Array<{
    date: string;
    galleryViews: number;
    photoViews: number;
    downloads: number;
    faceMatches: number;
    shares: number;
  }>;
  topPhotos: Array<{
    photoId: string;
    fileName: string;
    thumbnailUrl: string;
    views: number;
    downloads: number;
    totalScore: number;
  }>;
  contributors: Array<{
    userId: string;
    name: string;
    email: string;
    photoCount: number;
    totalBytes: number;
  }>;
  recentEvents: Array<{
    id: string;
    eventType: string;
    photoId: string | null;
    createdAt: string;
  }>;
}

export interface ServerIndexJobItem {
  id: string;
  photoId: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  facesDetected: number;
  error: string | null;
  createdAt: string | null;
  completedAt: string | null;
}

export interface ServerIndexStatusResponse {
  occasionId: string;
  totalPhotos: number;
  indexedPhotos: number;
  queuedJobs: number;
  runningJobs: number;
  completedJobs: number;
  failedJobs: number;
  jobs: ServerIndexJobItem[];
}

export interface EnqueueIndexResponse {
  queuedCount: number;
  snapshot: ServerIndexStatusResponse;
}

export type GroupMemberStatus = 'PENDING' | 'APPROVED' | 'DECLINED';

export interface GroupMemberPublic {
  id: string;
  occasionId: string;
  userId: string;
  userName: string;
  userEmail: string;
  requestedName: string;
  note: string | null;
  status: GroupMemberStatus;
  createdAt: string;
  reviewedAt: string | null;
}

export interface GroupInvitePreviewResponse {
  occasionId: string;
  name: string;
  description: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  venueMapUrl?: string | null;
  date: string;
  expiresAt: string | null;
  isExpired: boolean;
  brandName: string | null;
  accentColor: string;
  logoUrl: string | null;
  photographerBio: string | null;
  ownerName: string;
  photoCount: number;
  faceProcessedCount: number;
  inviteCode: string;
  isStudioTeam: boolean;
  myMembership: GroupMemberPublic | null;
}

export interface OccasionGroupManageResponse {
  occasionId: string;
  inviteCode: string;
  inviteUrl: string;
  pendingCount: number;
  approvedCount: number;
  declinedCount: number;
  notificationAt?: string | null;
  notificationMessage?: string | null;
  notificationSentAt?: string | null;
  sentNotificationsCount?: number;
  notificationsMuted?: boolean;
  members: GroupMemberPublic[];
}

export interface GroupNotifyResponse {
  sentCount: number;
  emailSentCount: number;
  notifiedNames: string[];
  triggeredAt: string;
}

export interface GroupNotificationPublic {
  id: string;
  occasionId: string;
  occasionName: string;
  circleId?: string | null;
  circleName?: string | null;
  title: string;
  message: string;
  triggerType: string;
  emailSent: boolean;
  targetUrl: string;
  occasionMuted?: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  unreadCount: number;
  notifications: GroupNotificationPublic[];
}

export interface GroupNotificationPreferenceResponse {
  occasionId: string;
  muted: boolean;
}

export interface GroupInviteRotateResponse {
  inviteCode: string;
  inviteUrl: string;
}

export interface MyGroupSummary {
  membershipId: string;
  occasionId: string;
  occasionName: string;
  venueName?: string | null;
  venueAddress?: string | null;
  venueMapUrl?: string | null;
  occasionDate: string;
  expiresAt: string | null;
  isExpired: boolean;
  accessCode: string;
  inviteCode: string | null;
  brandName: string | null;
  accentColor: string;
  logoUrl: string | null;
  ownerName: string;
  status: GroupMemberStatus;
  requestedName: string;
  photoCount: number;
  faceProcessedCount: number;
  previewThumbnailUrls: string[];
  mediaToken: string | null;
}

export interface GroupGalleryPhotoItem {
  id: string;
  fileName: string;
  width: number | null;
  height: number | null;
  faceProcessed: boolean;
  faceCount: number;
  thumbnailUrl: string;
  serveUrl: string;
  createdAt: string;
  reactionSummary?: PhotoReactionSummary;
}

export interface GroupGalleryResponse {
  id: string;
  name: string;
  description: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  venueMapUrl?: string | null;
  date: string;
  expiresAt: string | null;
  isExpired: boolean;
  accessCode: string;
  brandName: string | null;
  accentColor: string;
  logoUrl: string | null;
  photographerBio: string | null;
  circleId?: string | null;
  circleName?: string | null;
  groupRestricted?: boolean;
  photoCount: number;
  faceProcessedCount: number;
  messageCount?: number;
  notificationsMuted?: boolean;
  mediaToken: string;
  isStudioTeam: boolean;
  membership: GroupMemberPublic | null;
  rsvp?: OccasionRsvpSummary | null;
  smartAlbums?: SmartAlbumPublic[];
  photos: GroupGalleryPhotoItem[];
}

export type GroupChatSenderRole = 'HOST' | 'TEAM' | 'MEMBER';

export interface GroupChatMessagePublic {
  id: string;
  occasionId: string;
  userId: string;
  senderName: string;
  senderRole: GroupChatSenderRole;
  body: string;
  isMine: boolean;
  canDelete: boolean;
  createdAt: string;
}

export interface GroupChatListResponse {
  occasionId: string;
  occasionName: string;
  participantCount: number;
  notificationsMuted?: boolean;
  messages: GroupChatMessagePublic[];
}

export type CircleMemberRole = 'ADMIN' | 'MEMBER';
export type CircleMemberStatus = 'INVITED' | 'PENDING' | 'APPROVED' | 'DECLINED';
export type OccasionRsvpStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface OccasionInviteMemberPublic {
  userId: string;
  name: string;
  email: string;
  isHost: boolean;
  status: OccasionRsvpStatus;
  note?: string | null;
  respondedAt?: string | null;
}

export interface OccasionRsvpSummary {
  occasionId: string;
  myStatus?: OccasionRsvpStatus | null;
  myNote?: string | null;
  acceptedCount: number;
  pendingCount: number;
  declinedCount: number;
  attendees: OccasionInviteMemberPublic[];
  invitations: OccasionInviteMemberPublic[];
}

export interface CircleMemberPublic {
  id: string;
  circleId: string;
  userId?: string | null;
  invitedEmail?: string | null;
  userName: string;
  userEmail: string;
  requestedName: string;
  role: CircleMemberRole;
  status: CircleMemberStatus;
  note?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
}

export interface CircleSummary {
  id: string;
  name: string;
  description?: string | null;
  accentColor: string;
  allowMemberOccasions: boolean;
  createdById: string;
  creatorName: string;
  myRole: CircleMemberRole;
  myStatus: CircleMemberStatus;
  memberCount: number;
  pendingCount: number;
  occasionCount: number;
  messageCount?: number;
  inviteCode?: string | null;
  inviteUrl?: string | null;
  canCreateOccasion: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CirclePendingInviteItem {
  membershipId: string;
  circleId: string;
  circleName: string;
  description?: string | null;
  accentColor: string;
  invitedByName: string;
  memberCount: number;
  occasionCount: number;
  role: CircleMemberRole;
  createdAt: string;
}

export interface PendingOccasionInviteItem {
  occasionId: string;
  occasionName: string;
  description?: string | null;
  circleId: string;
  circleName: string;
  accentColor: string;
  hostName: string;
  date: string;
  venueName?: string | null;
  venueAddress?: string | null;
  venueMapUrl?: string | null;
  accessCode: string;
  acceptedCount: number;
  attendees: OccasionInviteMemberPublic[];
}

export interface MyCirclesResponse {
  circles: CircleSummary[];
  invitations: CirclePendingInviteItem[];
  occasionInvitations?: PendingOccasionInviteItem[];
}

export interface CircleOccasionItem {
  id: string;
  name: string;
  description?: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
  venueMapUrl?: string | null;
  date: string;
  durationDays?: number | null;
  expiresAt?: string | null;
  isExpired: boolean;
  accessCode: string;
  isActive: boolean;
  brandName?: string | null;
  accentColor: string;
  logoUrl?: string | null;
  photoCount: number;
  faceProcessedCount: number;
  userId: string;
  creatorName: string;
  isStudioTeam: boolean;
  role: string;
  mediaToken?: string | null;
  previewPhotoIds: string[];
  rsvp?: OccasionRsvpSummary | null;
  createdAt: string;
}

export interface CircleDetailResponse {
  circle: CircleSummary;
  members: CircleMemberPublic[];
  occasions: CircleOccasionItem[];
  canCreateOccasion: boolean;
}

export interface CircleInvitePreviewResponse {
  circleId: string;
  name: string;
  description?: string | null;
  accentColor: string;
  creatorName: string;
  memberCount: number;
  occasionCount: number;
  inviteCode: string;
  allowMemberOccasions: boolean;
  myMembership?: CircleMemberPublic | null;
}

export interface CircleInviteRotateResponse {
  inviteCode: string;
  inviteUrl: string;
}

export interface CircleCreateInput {
  name: string;
  description?: string | null;
  accentColor?: string;
  allowMemberOccasions?: boolean;
}

export interface CircleUpdateInput {
  name?: string;
  description?: string | null;
  accentColor?: string;
  allowMemberOccasions?: boolean;
}

export interface CircleInviteEmailInput {
  email: string;
  name?: string | null;
  role?: CircleMemberRole;
}

export type CircleMessageType = 'TEXT' | 'OCCASION_INVITE';

export interface CircleChatOccasionPreview {
  id: string;
  name: string;
  date: string;
  venueName?: string | null;
  venueAddress?: string | null;
  accentColor: string;
  accessCode: string;
  photoCount: number;
  isExpired: boolean;
  rsvp: OccasionRsvpSummary;
}

export interface CircleChatMessagePublic {
  id: string;
  circleId: string;
  userId: string;
  senderName: string;
  senderRole: 'ADMIN' | 'MEMBER';
  messageType: CircleMessageType;
  body: string;
  occasionId?: string | null;
  occasion?: CircleChatOccasionPreview | null;
  isMine: boolean;
  canDelete: boolean;
  createdAt: string;
}

export interface CircleChatListResponse {
  circleId: string;
  circleName: string;
  participantCount: number;
  notificationsMuted: boolean;
  messages: CircleChatMessagePublic[];
}

export interface CircleNotificationPreferenceResponse {
  circleId: string;
  muted: boolean;
}
