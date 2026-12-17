import { ApiError } from '@snapshare/api-client';
import { combineDateAndTimeToIso } from '@snapshare/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import FaceScanSection from '@/components/FaceScanSection';
import CameraFtpPanel from '@/components/CameraFtpPanel';
import LiveFolderSyncPanel from '@/components/LiveFolderSyncPanel';
import Navbar from '@/components/Navbar';
import OccasionGroupPanel from '@/components/OccasionGroupPanel';
import PeopleFilterBar from '@/components/PeopleFilterBar';
import PhotoUploader from '@/components/PhotoUploader';
import { AuthProvider } from '@/contexts/AuthContext';
import CircleDetailPage from '@/pages/CircleDetailPage';
import JoinCirclePage from '@/pages/JoinCirclePage';
import OccasionDetailPage from '@/pages/OccasionDetailPage';
import OccasionRsvpWidget from '@/components/OccasionRsvpWidget';
import DashboardPage from '@/pages/DashboardPage';
import GroupGalleryPage from '@/pages/GroupGalleryPage';
import GuestGalleryPage from '@/pages/GuestGalleryPage';
import HomePage from '@/pages/HomePage';
import JoinGroupPage from '@/pages/JoinGroupPage';
import NewOccasionPage from '@/pages/NewOccasionPage';
import { api, tokenStorage } from '@/lib/api';

function renderWithProviders(ui: React.ReactElement, initialRoute = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AuthProvider>{ui}</AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Phase 2 React web UI', () => {
  it('renders HomePage and navigates to guest gallery code', async () => {
    renderWithProviders(
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/gallery/:code" element={<div>Gallery Target Route</div>} />
      </Routes>
    );

    expect(await screen.findByText(/Every Moment Shared\./i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('e.g. A7K9M2P4'), {
      target: { value: 'wed2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Open gallery/i }));

    expect(await screen.findByText('Gallery Target Route')).toBeInTheDocument();
  });

  it('renders PhotoUploader with direct upload & parallel indexing toggle', () => {
    const onAutoChange = vi.fn();
    render(
      <PhotoUploader
        occasionId="occ-1"
        autoIndex={true}
        onAutoIndexChange={onAutoChange}
        onPhotoUploaded={vi.fn()}
        onUploadBatchFinished={vi.fn()}
      />
    );

    expect(screen.getByText(/Direct upload \(all scenes accepted\)/i)).toBeInTheDocument();
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).toBeChecked();
    fireEvent.click(checkbox);
    expect(onAutoChange).toHaveBeenCalledWith(false);
  });

  it('renders GuestGalleryPage with privacy-first selfie gate', async () => {
    const getSpy = vi.spyOn(api.gallery, 'get').mockResolvedValue({
      id: 'occ-1',
      name: 'Riya & Kabir Reception',
      description: 'Evening photos',
      date: '2026-12-10T18:00:00Z',
      accessCode: 'RK2026',
      isActive: true,
      brandName: 'Atelier Frame',
      accentColor: '#8b5cf6',
      logoUrl: null,
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      photoCount: 42,
      faceProcessedCount: 40,
      slideshowToken: null,
      photos: [],
    });
    const eventSpy = vi
      .spyOn(api.gallery, 'recordEvent')
      .mockResolvedValue({ recorded: true, id: 'ev-1' });

    renderWithProviders(
      <Routes>
        <Route path="/gallery/:code" element={<GuestGalleryPage />} />
      </Routes>,
      '/gallery/RK2026'
    );

    expect(await screen.findByText('Riya & Kabir Reception')).toBeInTheDocument();
    expect(screen.getByText(/Private Face-Matched Access/i)).toBeInTheDocument();
    expect(screen.getByText(/42 event photos/i)).toBeInTheDocument();

    getSpy.mockRestore();
    eventSpy.mockRestore();
  });

  it('uploads guest portrait directly to server AI matching endpoint and updates sensitivity', async () => {
    const getSpy = vi.spyOn(api.gallery, 'get').mockResolvedValue({
      id: 'occ-1',
      name: 'Meera & Dev Sangeet',
      description: 'Dance night',
      date: '2026-12-12T18:00:00Z',
      accessCode: 'MD2026',
      isActive: true,
      brandName: 'Atelier Frame',
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      photoCount: 12,
      faceProcessedCount: 12,
      slideshowToken: null,
      photos: [],
    });
    const eventSpy = vi
      .spyOn(api.gallery, 'recordEvent')
      .mockResolvedValue({ recorded: true, id: 'ev-2' });
    const matchSpy = vi.spyOn(api.faces, 'matchGuestSelfieImage').mockResolvedValue({
      occasionId: 'occ-1',
      matchToken: 'mt-123',
      indexedPhotoCount: 12,
      totalPhotoCount: 12,
      sensitivity: 'balanced',
      threshold: 0.36,
      matches: [
        {
          id: 'p1',
          fileName: 'dance-01.jpg',
          width: 1200,
          height: 800,
          distance: 0.25,
          confidence: 75,
          thumbnailUrl: '/api/v1/photos/p1/serve?type=thumb',
          serveUrl: '/api/v1/photos/p1/serve',
          createdAt: '2026-12-12T18:10:00Z',
        },
      ],
    });

    const { container } = renderWithProviders(
      <Routes>
        <Route path="/gallery/:code" element={<GuestGalleryPage />} />
      </Routes>,
      '/gallery/MD2026'
    );

    expect(await screen.findByText('Meera & Dev Sangeet')).toBeInTheDocument();

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const portrait = new File([new Uint8Array([1, 2, 3])], 'portrait.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(fileInput, { target: { files: [portrait] } });

    expect(await screen.findByText('Your Matched Photos (1)')).toBeInTheDocument();
    expect(matchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        accessCode: 'MD2026',
        sensitivity: 'balanced',
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Strict' }));
    await waitFor(() =>
      expect(matchSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          accessCode: 'MD2026',
          sensitivity: 'strict',
        })
      )
    );
    expect(screen.getByText('Your Matched Photos (1)')).toBeInTheDocument();

    getSpy.mockRestore();
    eventSpy.mockRestore();
    matchSpy.mockRestore();
  });

  it('switches interactive group invite, selfie, delivery modes and FAQ on HomePage', async () => {
    renderWithProviders(<HomePage />);

    expect(await screen.findByText('Beach Sunset Party')).toBeInTheDocument();
    expect(screen.getByText(/4 attending/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(await screen.findByText(/3 attending/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Selfie Finder/i }));
    expect(await screen.findByText('Unlocked 3 photos for Riya')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Kabir/i }));
    expect(await screen.findByText('Unlocked 3 photos for Kabir')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Show all \(6\)/i }));
    expect(await screen.findByText('Showing all 6 sample event photos')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Event Delivery/i }));
    expect(await screen.findByText(/Riya & Kabir Reception/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /How do Private Groups and Unified Group Chat work/i })
    );
    expect(
      await screen.findByText(/drops an interactive Party Invite card right into chat/i)
    ).toBeInTheDocument();
  });

  it('renders photo collages with mediaToken on DashboardPage', async () => {
    const occSpy = vi.spyOn(api.occasions, 'list').mockResolvedValue([
      {
        id: 'occ-99',
        name: 'Aarav & Tara Reception',
        description: null,
        date: '2026-12-20T00:00:00Z',
        accessCode: 'AT2026',
        isActive: true,
        userId: 'user-1',
        brandName: 'Tara Studios',
        logoUrl: null,
        accentColor: '#C85A32',
        photographerBio: null,
        slideshowEnabled: true,
        slideshowInterval: 5,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
        role: 'OWNER',
        isOwner: true,
        photoCount: 6,
        faceProcessedCount: 6,
        collaboratorCount: 1,
        mediaToken: 'dash-mt',
        previewThumbnailUrls: [
          '/api/v1/photos/a1/serve?type=thumb',
          '/api/v1/photos/a2/serve?type=thumb',
          '/api/v1/photos/a3/serve?type=thumb',
        ],
      },
    ]);
    const collabSpy = vi.spyOn(api.collaborations, 'list').mockResolvedValue([]);
    const groupSpy = vi.spyOn(api.groups, 'listMine').mockResolvedValue([]);
    const notifSpy = vi
      .spyOn(api.notifications, 'list')
      .mockResolvedValue({ unreadCount: 0, notifications: [] });

    renderWithProviders(<DashboardPage />);

    expect(await screen.findByText('Aarav & Tara Reception')).toBeInTheDocument();
    expect(screen.getByText('1 occasion · 6 photos · 100% face-indexed')).toBeInTheDocument();
    const coverImg = screen.getByAltText('Aarav & Tara Reception cover') as HTMLImageElement;
    expect(coverImg.src).toContain('/api/v1/photos/a1/serve?type=thumb');
    expect(coverImg.src).toContain('token=dash-mt');

    occSpy.mockRestore();
    collabSpy.mockRestore();
    groupSpy.mockRestore();
    notifSpy.mockRestore();
  });

  it('lets photographer pick occasion planned time, expiry duration, and notification trigger on NewOccasionPage', async () => {
    const expectedDateIso = combineDateAndTimeToIso('2027-12-10', '19:30');
    const expectedNotifyIso = combineDateAndTimeToIso('2027-12-10', '09:30');
    const createSpy = vi.spyOn(api.occasions, 'create').mockResolvedValue({
      id: 'occ-new-1',
      name: 'Winter Gala',
      description: null,
      date: expectedDateIso,
      durationDays: 3,
      expiresAt: '2027-12-13T14:00:00Z',
      isExpired: false,
      notificationAt: expectedNotifyIso,
      notificationMessage: 'Doors open at 7:30 PM',
      notificationSentAt: null,
      accessCode: 'WG2026',
      isActive: true,
      userId: 'user-1',
      brandName: null,
      logoUrl: null,
      accentColor: '#18181b',
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      createdAt: '2027-12-07T10:00:00Z',
      updatedAt: '2027-12-07T10:00:00Z',
      role: 'OWNER',
      isOwner: true,
      photoCount: 0,
      faceProcessedCount: 0,
      collaboratorCount: 0,
    });

    renderWithProviders(
      <Routes>
        <Route path="/occasions/new" element={<NewOccasionPage />} />
        <Route path="/occasions/:id" element={<div>Created Studio View</div>} />
      </Routes>,
      '/occasions/new'
    );

    fireEvent.change(screen.getByLabelText(/Event Name/i), {
      target: { value: 'Winter Gala' },
    });
    fireEvent.change(screen.getByLabelText(/Event Date/i), {
      target: { value: '2027-12-10' },
    });
    fireEvent.change(screen.getByLabelText(/Planned Time/i), {
      target: { value: '19:30' },
    });
    fireEvent.change(screen.getByLabelText(/Trigger time on occasion day/i), {
      target: { value: '09:30' },
    });
    fireEvent.change(screen.getByLabelText('Notification reminder message'), {
      target: { value: 'Doors open at 7:30 PM' },
    });

    fireEvent.click(screen.getByRole('button', { name: '4 days' }));
    expect(screen.getByText('Expires Dec 14, 2027')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Custom expiry days'), {
      target: { value: '3' },
    });
    expect(screen.getByText('Expires Dec 13, 2027')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create occasion/i }));

    expect(await screen.findByText('Created Studio View')).toBeInTheDocument();
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Winter Gala',
        date: expectedDateIso,
        durationDays: 3,
        notificationAt: expectedNotifyIso,
        notificationMessage: 'Doors open at 7:30 PM',
      })
    );
    createSpy.mockRestore();
  });

  it('displays dedicated expired notice on GuestGalleryPage when backend returns 410', async () => {
    const getSpy = vi
      .spyOn(api.gallery, 'get')
      .mockRejectedValue(
        new ApiError(
          410,
          'This occasion gallery has expired and is no longer accepting guest access.'
        )
      );

    renderWithProviders(
      <Routes>
        <Route path="/gallery/:code" element={<GuestGalleryPage />} />
      </Routes>,
      '/gallery/EXPIRED1'
    );

    expect(await screen.findByText('Gallery expired')).toBeInTheDocument();
    expect(
      screen.getByText(/Guest access to this event gallery has ended after its scheduled window/i)
    ).toBeInTheDocument();

    getSpy.mockRestore();
  });

  it('filters guest group join requests by name and approves via OccasionGroupPanel', async () => {
    const manageSpy = vi.spyOn(api.groups, 'manage').mockResolvedValue({
      occasionId: 'occ-1',
      inviteCode: 'INV999',
      inviteUrl: 'https://snapshare-v2-web.vercel.app/join/INV999',
      pendingCount: 2,
      approvedCount: 0,
      declinedCount: 0,
      members: [
        {
          id: 'mem-1',
          occasionId: 'occ-1',
          userId: 'u-1',
          userName: 'Riya Sharma',
          userEmail: 'riya@example.com',
          requestedName: 'Riya Sharma (College)',
          note: null,
          status: 'PENDING',
          createdAt: '2026-12-07T00:00:00Z',
          reviewedAt: null,
        },
        {
          id: 'mem-2',
          occasionId: 'occ-1',
          userId: 'u-2',
          userName: 'Kabir Mehta',
          userEmail: 'kabir@example.com',
          requestedName: 'Kabir Mehta',
          note: null,
          status: 'PENDING',
          createdAt: '2026-12-07T00:01:00Z',
          reviewedAt: null,
        },
      ],
    });
    const reviewSpy = vi.spyOn(api.groups, 'reviewRequest').mockResolvedValue({
      id: 'mem-1',
      occasionId: 'occ-1',
      userId: 'u-1',
      userName: 'Riya Sharma',
      userEmail: 'riya@example.com',
      requestedName: 'Riya Sharma (College)',
      note: null,
      status: 'APPROVED',
      createdAt: '2026-12-07T00:00:00Z',
      reviewedAt: '2026-12-07T00:05:00Z',
    });

    renderWithProviders(<OccasionGroupPanel occasionId="occ-1" isOwner={true} />);

    expect(await screen.findByText('Riya Sharma (College)')).toBeInTheDocument();
    expect(screen.getByText('Kabir Mehta')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search requests by name'), {
      target: { value: 'Riya' },
    });
    expect(screen.queryByText('Kabir Mehta')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() =>
      expect(reviewSpy).toHaveBeenCalledWith('occ-1', 'mem-1', 'approve')
    );

    manageSpy.mockRestore();
    reviewSpy.mockRestore();
  });

  it('guides logged-out guests to register and lets signed-in guests request join on JoinGroupPage', async () => {
    const previewSpy = vi.spyOn(api.groups, 'getInvitePreview').mockResolvedValue({
      occasionId: 'occ-55',
      name: 'Neha & Arjun Sangeet',
      description: 'Friends & family group',
      date: '2026-12-18T18:00:00Z',
      expiresAt: '2026-12-23T18:00:00Z',
      isExpired: false,
      brandName: 'Studio Noor',
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      ownerName: 'Arjun Host',
      photoCount: 15,
      faceProcessedCount: 15,
      inviteCode: 'INV555',
      isStudioTeam: false,
      myMembership: null,
    });

    renderWithProviders(
      <Routes>
        <Route path="/join/:inviteCode" element={<JoinGroupPage />} />
      </Routes>,
      '/join/INV555'
    );

    expect(await screen.findByText('Neha & Arjun Sangeet')).toBeInTheDocument();
    const createLink = screen.getByRole('link', { name: /Create account to join/i });
    expect(createLink.getAttribute('href')).toBe('/register?redirect=%2Fjoin%2FINV555');

    // Now render as signed-in guest & submit join request
    await tokenStorage.setTokens({ accessToken: 'tok-guest', refreshToken: 'ref-guest' });
    const meSpy = vi.spyOn(api.auth, 'me').mockResolvedValue({
      id: 'g-1',
      email: 'aarav@guest.io',
      name: 'Aarav Patel',
      createdAt: '2026-12-07T00:00:00Z',
    });
    const reqSpy = vi.spyOn(api.groups, 'requestToJoin').mockResolvedValue({
      id: 'm-1',
      occasionId: 'occ-55',
      userId: 'g-1',
      userName: 'Aarav Patel',
      userEmail: 'aarav@guest.io',
      requestedName: 'Aarav Patel',
      note: 'College friend',
      status: 'PENDING',
      createdAt: '2026-12-07T00:02:00Z',
      reviewedAt: null,
    });

    renderWithProviders(
      <Routes>
        <Route path="/join/:inviteCode" element={<JoinGroupPage />} />
      </Routes>,
      '/join/INV555'
    );

    const nameInput = (await screen.findByLabelText(/Your Name/i)) as HTMLInputElement;
    expect(nameInput.value).toBe('Aarav Patel');
    fireEvent.change(screen.getByLabelText(/Note for host/i), {
      target: { value: 'College friend' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send request to join group/i }));

    await waitFor(() =>
      expect(reqSpy).toHaveBeenCalledWith('INV555', {
        name: 'Aarav Patel',
        note: 'College friend',
      })
    );

    previewSpy.mockRestore();
    meSpy.mockRestore();
    reqSpy.mockRestore();
    await tokenStorage.clearTokens();
  });

  it('lets approved group members browse all photos and switch to selfie face scan on GroupGalleryPage', async () => {
    const groupSpy = vi.spyOn(api.groups, 'getGallery').mockResolvedValue({
      id: 'occ-grp',
      name: 'Sam & Maya Wedding',
      description: null,
      date: '2026-12-18T12:00:00Z',
      expiresAt: '2026-12-25T12:00:00Z',
      isExpired: false,
      accessCode: 'SM2026',
      brandName: null,
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      photoCount: 2,
      faceProcessedCount: 2,
      mediaToken: 'grp-mt',
      isStudioTeam: false,
      membership: {
        id: 'm-1',
        occasionId: 'occ-grp',
        userId: 'u-9',
        userName: 'Riya',
        userEmail: 'riya@example.com',
        requestedName: 'Riya',
        note: null,
        status: 'APPROVED',
        createdAt: '2026-12-07T00:00:00Z',
        reviewedAt: '2026-12-07T00:01:00Z',
      },
      photos: [
        {
          id: 'p1',
          fileName: 'couple.jpg',
          width: 1200,
          height: 800,
          faceProcessed: true,
          faceCount: 2,
          thumbnailUrl: '/api/v1/photos/p1/serve?type=thumb',
          serveUrl: '/api/v1/photos/p1/serve',
          createdAt: '2026-12-07T00:00:00Z',
        },
        {
          id: 'p2',
          fileName: 'stage-decor.jpg',
          width: 1200,
          height: 800,
          faceProcessed: true,
          faceCount: 0,
          thumbnailUrl: '/api/v1/photos/p2/serve?type=thumb',
          serveUrl: '/api/v1/photos/p2/serve',
          createdAt: '2026-12-07T00:01:00Z',
        },
      ],
    });

    renderWithProviders(
      <Routes>
        <Route path="/groups/:occasionId" element={<GroupGalleryPage />} />
      </Routes>,
      '/groups/occ-grp'
    );

    expect(await screen.findByText('All photos (2)')).toBeInTheDocument();
    expect(screen.getByText('stage-decor.jpg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Find my photos/i }));
    expect(
      await screen.findByText(/Scan your face to search your individual photos/i)
    ).toBeInTheDocument();

    groupSpy.mockRestore();
  });

  it('saves notification trigger time and sends manual group notifications from OccasionGroupPanel', async () => {
    const manageSpy = vi.spyOn(api.groups, 'manage').mockResolvedValue({
      occasionId: 'occ-nt',
      inviteCode: 'INV777',
      inviteUrl: 'https://snapshare-v2-web.vercel.app/join/INV777',
      pendingCount: 0,
      approvedCount: 3,
      declinedCount: 0,
      notificationAt: null,
      notificationMessage: null,
      notificationSentAt: null,
      sentNotificationsCount: 0,
      members: [],
    });
    const updateSpy = vi.spyOn(api.occasions, 'update').mockResolvedValue({
      id: 'occ-nt',
      name: 'Haldi Ceremony',
      description: null,
      date: '2026-12-15T10:00:00Z',
      accessCode: 'HALDI',
      isActive: true,
      userId: 'u-1',
      brandName: null,
      logoUrl: null,
      accentColor: '#18181b',
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      createdAt: '2026-12-09T00:00:00Z',
      updatedAt: '2026-12-09T00:00:00Z',
      role: 'OWNER',
      isOwner: true,
      photoCount: 0,
      faceProcessedCount: 0,
      collaboratorCount: 0,
    });
    const notifySpy = vi.spyOn(api.groups, 'notify').mockResolvedValue({
      sentCount: 3,
      emailSentCount: 0,
      notifiedNames: ['Riya', 'Kabir', 'Ananya'],
      triggeredAt: '2026-12-09T18:00:00Z',
    });

    renderWithProviders(
      <OccasionGroupPanel
        occasionId="occ-nt"
        occasionDate="2026-12-15T10:00:00Z"
        isOwner={true}
      />
    );

    expect(await screen.findByText(/Occasion-Day Group Notification/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Notification trigger date'), {
      target: { value: '2026-12-15' },
    });
    fireEvent.change(screen.getByLabelText('Notification trigger time'), {
      target: { value: '08:30' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save trigger time/i }));

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith(
        'occ-nt',
        expect.objectContaining({
          notificationAt: combineDateAndTimeToIso('2026-12-15', '08:30'),
        })
      )
    );

    fireEvent.click(screen.getByRole('button', { name: /Notify group now \(3\)/i }));
    expect(await screen.findByText('Sent notification to 3 group members.')).toBeInTheDocument();
    expect(notifySpy).toHaveBeenCalled();

    manageSpy.mockRestore();
    updateSpy.mockRestore();
    notifySpy.mockRestore();
  });

  it('displays unread notifications badge and popover list in Navbar', async () => {
    await tokenStorage.setTokens({ accessToken: 'tok-u1', refreshToken: 'ref-u1' });
    const meSpy = vi.spyOn(api.auth, 'me').mockResolvedValue({
      id: 'u-1',
      email: 'riya@example.com',
      name: 'Riya',
      createdAt: '2026-12-01T00:00:00Z',
    });
    const listSpy = vi.spyOn(api.notifications, 'list').mockResolvedValue({
      unreadCount: 1,
      notifications: [
        {
          id: 'n-1',
          occasionId: 'occ-1',
          occasionName: 'Sangeet Night',
          title: 'Sangeet Night · Event Reminder',
          message: 'Open the group gallery to scan your selfie!',
          triggerType: 'SCHEDULED',
          emailSent: false,
          targetUrl: '/groups/occ-1',
          readAt: null,
          createdAt: '2026-12-09T12:00:00Z',
        },
      ],
    });
    const readAllSpy = vi.spyOn(api.notifications, 'markAllRead').mockResolvedValue({
      markedRead: 1,
    });

    renderWithProviders(<Navbar />);

    const bellBtns = await screen.findAllByRole('button', { name: 'Notifications' });
    expect(bellBtns.length).toBeGreaterThan(0);
    expect(await screen.findAllByText('1')).not.toHaveLength(0);

    fireEvent.click(bellBtns[0]);
    expect(await screen.findByText('Sangeet Night · Event Reminder')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
    await waitFor(() => expect(readAllSpy).toHaveBeenCalled());

    meSpy.mockRestore();
    listSpy.mockRestore();
    readAllSpy.mockRestore();
    await tokenStorage.clearTokens();
  });

  it('supports photo like/emoji reactions and group chat tab inside GroupGalleryPage', async () => {
    const groupSpy = vi.spyOn(api.groups, 'getGallery').mockResolvedValue({
      id: 'occ-chat',
      name: 'Maya & Dev Sangeet',
      description: null,
      date: '2026-12-20T18:00:00Z',
      expiresAt: '2026-12-27T18:00:00Z',
      isExpired: false,
      accessCode: 'MD2026',
      brandName: null,
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      photoCount: 1,
      faceProcessedCount: 1,
      messageCount: 1,
      mediaToken: 'grp-mt-chat',
      isStudioTeam: false,
      membership: {
        id: 'm-2',
        occasionId: 'occ-chat',
        userId: 'u-9',
        userName: 'Riya',
        userEmail: 'riya@example.com',
        requestedName: 'Riya',
        note: null,
        status: 'APPROVED',
        createdAt: '2026-12-09T00:00:00Z',
        reviewedAt: '2026-12-09T00:05:00Z',
      },
      photos: [
        {
          id: 'p-1',
          fileName: 'sangeet-dance.jpg',
          width: 1200,
          height: 800,
          faceProcessed: true,
          faceCount: 3,
          thumbnailUrl: '/api/v1/photos/p-1/serve?type=thumb',
          serveUrl: '/api/v1/photos/p-1/serve',
          createdAt: '2026-12-09T00:00:00Z',
          reactionSummary: {
            totalCount: 1,
            peopleCount: 1,
            likePeopleCount: 1,
            counts: [{ emoji: '👍', count: 1, reacted: false }],
            reactors: [{ name: 'Arjun', emojis: ['👍'], reactedAt: '2026-12-09T11:50:00Z' }],
          },
        },
      ],
    });
    const toggleReactionSpy = vi
      .spyOn(api.photos, 'toggleReaction')
      .mockResolvedValueOnce({
        photoId: 'p-1',
        occasionId: 'occ-chat',
        emoji: '❤️',
        added: true,
        summary: {
          totalCount: 2,
          peopleCount: 2,
          likePeopleCount: 2,
          counts: [
            { emoji: '❤️', count: 1, reacted: true },
            { emoji: '👍', count: 1, reacted: false },
          ],
          reactors: [
            { name: 'Riya', emojis: ['❤️'], reactedAt: '2026-12-09T12:00:00Z' },
            { name: 'Arjun', emojis: ['👍'], reactedAt: '2026-12-09T11:50:00Z' },
          ],
        },
      })
      .mockResolvedValueOnce({
        photoId: 'p-1',
        occasionId: 'occ-chat',
        emoji: '🔥',
        added: true,
        summary: {
          totalCount: 3,
          peopleCount: 2,
          likePeopleCount: 2,
          counts: [
            { emoji: '❤️', count: 1, reacted: true },
            { emoji: '👍', count: 1, reacted: false },
            { emoji: '🔥', count: 1, reacted: true },
          ],
          reactors: [
            { name: 'Riya', emojis: ['❤️', '🔥'], reactedAt: '2026-12-09T12:01:00Z' },
            { name: 'Arjun', emojis: ['👍'], reactedAt: '2026-12-09T11:50:00Z' },
          ],
        },
      });
    const muteSpy = vi
      .spyOn(api.groups, 'setNotificationPreference')
      .mockResolvedValue({ occasionId: 'occ-chat', muted: true });
    const listMessagesSpy = vi.spyOn(api.groups, 'listMessages').mockResolvedValue({
      occasionId: 'occ-chat',
      occasionName: 'Maya & Dev Sangeet',
      participantCount: 4,
      notificationsMuted: true,
      messages: [
        {
          id: 'msg-1',
          occasionId: 'occ-chat',
          userId: 'host-1',
          senderName: 'Studio Host',
          senderRole: 'HOST',
          body: 'Photos from the Sangeet dance floor are live!',
          isMine: false,
          canDelete: false,
          createdAt: '2026-12-09T12:00:00Z',
        },
      ],
    });
    const postMessageSpy = vi.spyOn(api.groups, 'postMessage').mockResolvedValue({
      id: 'msg-2',
      occasionId: 'occ-chat',
      userId: 'u-9',
      senderName: 'Riya',
      senderRole: 'MEMBER',
      body: 'These candid shots look amazing!',
      isMine: true,
      canDelete: true,
      createdAt: '2026-12-09T12:05:00Z',
    });

    renderWithProviders(
      <Routes>
        <Route path="/groups/:occasionId" element={<GroupGalleryPage />} />
      </Routes>,
      '/groups/occ-chat'
    );

    expect(await screen.findByText('sangeet-dance.jpg')).toBeInTheDocument();

    // React with Like ❤️ then pick Fire 🔥 from emoji picker and view reactor names
    fireEvent.click(screen.getByRole('button', { name: 'Like photo' }));
    await waitFor(() =>
      expect(toggleReactionSpy).toHaveBeenCalledWith('p-1', { emoji: '❤️', token: undefined }, true)
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add emoji reaction' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Fire 🔥/i }));
    await waitFor(() =>
      expect(toggleReactionSpy).toHaveBeenCalledWith('p-1', { emoji: '🔥', token: undefined }, true)
    );

    fireEvent.click(screen.getByRole('button', { name: /View people who reacted \(2\)/i }));
    expect(await screen.findByRole('dialog', { name: 'People who reacted' })).toBeInTheDocument();
    expect(screen.getByText('2 people reacted')).toBeInTheDocument();

    // Mute notifications for this occasion group
    fireEvent.click(screen.getByRole('button', { name: 'Mute notifications' }));
    await waitFor(() => expect(muteSpy).toHaveBeenCalledWith('occ-chat', true));

    // Open Group Chat tab and send a message
    fireEvent.click(screen.getByRole('button', { name: /Group chat/i }));
    expect(
      await screen.findByText('Photos from the Sangeet dance floor are live!')
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Group chat message'), {
      target: { value: 'These candid shots look amazing!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(postMessageSpy).toHaveBeenCalledWith('occ-chat', 'These candid shots look amazing!')
    );

    groupSpy.mockRestore();
    toggleReactionSpy.mockRestore();
    muteSpy.mockRestore();
    listMessagesSpy.mockRestore();
    postMessageSpy.mockRestore();
  });

  it('lets public selfie-matched guests like a matched photo using matchToken', async () => {
    const getSpy = vi.spyOn(api.gallery, 'get').mockResolvedValue({
      id: 'occ-pub',
      name: 'Garden Brunch',
      description: null,
      date: '2026-12-21T11:00:00Z',
      accessCode: 'GB2026',
      isActive: true,
      brandName: null,
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      photoCount: 4,
      faceProcessedCount: 4,
      slideshowToken: null,
      photos: [],
    });
    const eventSpy = vi
      .spyOn(api.gallery, 'recordEvent')
      .mockResolvedValue({ recorded: true, id: 'ev-pub' });
    const matchSpy = vi.spyOn(api.faces, 'matchGuestSelfieImage').mockResolvedValue({
      occasionId: 'occ-pub',
      matchToken: 'signed-guest-mt',
      indexedPhotoCount: 4,
      totalPhotoCount: 4,
      sensitivity: 'balanced',
      threshold: 0.48,
      matches: [
        {
          id: 'p-guest-1',
          fileName: 'brunch-toast.jpg',
          width: 1000,
          height: 800,
          distance: 0.2,
          confidence: 88,
          thumbnailUrl: '/api/v1/photos/p-guest-1/serve?type=thumb',
          serveUrl: '/api/v1/photos/p-guest-1/serve',
          createdAt: '2026-12-21T11:15:00Z',
          reactionSummary: { totalCount: 0, counts: [] },
        },
      ],
    });
    const reactionSpy = vi.spyOn(api.photos, 'toggleReaction').mockResolvedValue({
      photoId: 'p-guest-1',
      occasionId: 'occ-pub',
      emoji: '❤️',
      added: true,
      summary: { totalCount: 1, counts: [{ emoji: '❤️', count: 1, reacted: true }] },
    });

    const { container } = renderWithProviders(
      <Routes>
        <Route path="/gallery/:code" element={<GuestGalleryPage />} />
      </Routes>,
      '/gallery/GB2026'
    );

    expect(await screen.findByText('Garden Brunch')).toBeInTheDocument();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: {
        files: [new File([new Uint8Array([1, 2, 3])], 'selfie.jpg', { type: 'image/jpeg' })],
      },
    });

    expect(await screen.findByText('Your Matched Photos (1)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Like photo' }));

    await waitFor(() =>
      expect(reactionSpy).toHaveBeenCalledWith(
        'p-guest-1',
        { emoji: '❤️', token: 'signed-guest-mt' },
        false
      )
    );

    getSpy.mockRestore();
    eventSpy.mockRestore();
    matchSpy.mockRestore();
    reactionSpy.mockRestore();
  });

  it('suggests venue locations during occasion creation and shows Google Maps link on GuestGalleryPage', async () => {
    const suggestSpy = vi.spyOn(api.locations, 'suggest').mockResolvedValue({
      suggestions: [
        {
          name: 'Taj Falaknuma Palace',
          address: 'Engine Bowli, Hyderabad, Telangana',
          lat: 17.3313,
          lng: 78.4675,
          placeId: 'place_taj_1',
          mapsUrl:
            'https://www.google.com/maps/search/?api=1&query=17.331300,78.467500&query_place_id=place_taj_1',
          source: 'google_places',
        },
      ],
    });
    const createSpy = vi.spyOn(api.occasions, 'create').mockResolvedValue({
      id: 'occ-loc-1',
      name: 'Royal Reception',
      description: null,
      venueName: 'Taj Falaknuma Palace',
      venueAddress: 'Engine Bowli, Hyderabad, Telangana',
      venueLat: 17.3313,
      venueLng: 78.4675,
      venuePlaceId: 'place_taj_1',
      venueMapUrl:
        'https://www.google.com/maps/search/?api=1&query=17.331300,78.467500&query_place_id=place_taj_1',
      date: '2026-12-20T18:30:00Z',
      accessCode: 'ROY2026',
      isActive: true,
      brandName: null,
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      userId: 'u1',
      role: 'OWNER',
      isOwner: true,
      photoCount: 0,
      faceProcessedCount: 0,
      collaboratorCount: 0,
      createdAt: '2026-12-11T00:00:00Z',
      updatedAt: '2026-12-11T00:00:00Z',
    });

    renderWithProviders(
      <Routes>
        <Route path="/occasions/new" element={<NewOccasionPage />} />
        <Route path="/occasions/:id" element={<div>Studio Target</div>} />
      </Routes>,
      '/occasions/new'
    );

    fireEvent.change(screen.getByLabelText('Event Name'), {
      target: { value: 'Royal Reception' },
    });
    fireEvent.change(screen.getByLabelText('Venue Location (optional)'), {
      target: { value: 'Taj Falaknuma' },
    });

    const option = await screen.findByRole('option', { name: /Taj Falaknuma Palace/i });
    fireEvent.click(option);

    expect(screen.getByRole('button', { name: /Pinned on map/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Create Occasion/i }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Royal Reception',
          venueName: 'Taj Falaknuma Palace',
          venueAddress: 'Engine Bowli, Hyderabad, Telangana',
          venueLat: 17.3313,
          venueLng: 78.4675,
          venuePlaceId: 'place_taj_1',
        })
      )
    );

    // GuestGalleryPage renders venue location & Google Maps redirect link
    const getSpy = vi.spyOn(api.gallery, 'get').mockResolvedValue({
      id: 'occ-loc-1',
      name: 'Royal Reception',
      description: null,
      venueName: 'Taj Falaknuma Palace',
      venueAddress: 'Engine Bowli, Hyderabad, Telangana',
      venueLat: 17.3313,
      venueLng: 78.4675,
      venuePlaceId: 'place_taj_1',
      venueMapUrl:
        'https://www.google.com/maps/search/?api=1&query=17.331300,78.467500&query_place_id=place_taj_1',
      date: '2026-12-20T18:30:00Z',
      accessCode: 'ROY2026',
      isActive: true,
      brandName: null,
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      photoCount: 10,
      faceProcessedCount: 10,
      slideshowToken: null,
      photos: [],
    });
    const eventSpy = vi
      .spyOn(api.gallery, 'recordEvent')
      .mockResolvedValue({ recorded: true, id: 'ev-loc' });

    renderWithProviders(
      <Routes>
        <Route path="/gallery/:code" element={<GuestGalleryPage />} />
      </Routes>,
      '/gallery/ROY2026'
    );

    const mapsLink = await screen.findByRole('link', { name: /Open in Google Maps/i });
    expect(mapsLink).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=17.331300,78.467500&query_place_id=place_taj_1'
    );
    expect(mapsLink).toHaveAttribute('target', '_blank');
    expect(screen.getByText('Taj Falaknuma Palace')).toBeInTheDocument();

    suggestSpy.mockRestore();
    createSpy.mockRestore();
    getSpy.mockRestore();
    eventSpy.mockRestore();
  });

  it('resolves pasted Google Maps share links and lets hosts drop a pin on interactive map picker', async () => {
    const resolveSpy = vi.spyOn(api.locations, 'resolveLink').mockResolvedValue({
      resolvedFrom: 'google_maps_url',
      suggestion: {
        name: 'Sandhya Convention',
        address: 'Gachibowli Circle, Hyderabad, Telangana',
        lat: 17.44229,
        lng: 78.34887,
        placeId: null,
        mapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.442290,78.348870',
        source: 'openstreetmap',
      },
    });
    const reverseSpy = vi.spyOn(api.locations, 'reverse').mockResolvedValue({
      name: 'Jubilee Enclave Road',
      address: 'Jubilee Enclave, Madhapur, Hyderabad, Telangana',
      lat: 17.45,
      lng: 78.38,
      placeId: null,
      mapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.450000,78.380000',
      source: 'openstreetmap',
    });

    renderWithProviders(
      <Routes>
        <Route path="/occasions/new" element={<NewOccasionPage />} />
      </Routes>,
      '/occasions/new'
    );

    const venueInput = screen.getByLabelText('Venue Location (optional)') as HTMLInputElement;
    fireEvent.change(venueInput, {
      target: { value: 'https://maps.app.goo.gl/SandhyaShort123' },
    });

    await waitFor(() =>
      expect(resolveSpy).toHaveBeenCalledWith('https://maps.app.goo.gl/SandhyaShort123')
    );
    await waitFor(() => expect(venueInput.value).toBe('Sandhya Convention'));
    expect(screen.getByText('Pinned exact location from link')).toBeInTheDocument();

    // Open interactive "Pick on map" modal, click canvas to drop pin, and confirm
    fireEvent.click(screen.getByRole('button', { name: /Pick on map/i }));
    expect(await screen.findByRole('dialog', { name: 'Pin venue location on map' })).toBeInTheDocument();

    const canvas = screen.getByTestId('interactive-map-canvas');
    fireEvent.mouseDown(canvas, { button: 0, clientX: 120, clientY: 90 });
    fireEvent.mouseUp(canvas, { button: 0, clientX: 120, clientY: 90 });

    await waitFor(() => expect(reverseSpy).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Use this pinned location/i }));

    expect(screen.queryByRole('dialog', { name: 'Pin venue location on map' })).not.toBeInTheDocument();
    expect(screen.getByText('Venue coordinates pinned from map')).toBeInTheDocument();

    resolveSpy.mockRestore();
    reverseSpy.mockRestore();
  });

  it('renders CircleDetailPage with prominent + Create Occasion symbol navigating to restricted creation', async () => {
    const circleSpy = vi.spyOn(api.circles, 'get').mockResolvedValue({
      circle: {
        id: 'circle-1',
        name: 'College Reunion Crew',
        description: 'Weekend getaways',
        accentColor: '#b45309',
        allowMemberOccasions: true,
        createdById: 'u1',
        creatorName: 'Rohan',
        myRole: 'ADMIN',
        myStatus: 'APPROVED',
        memberCount: 3,
        pendingCount: 1,
        occasionCount: 1,
        inviteCode: 'REUNION26',
        inviteUrl: 'https://snapshare.test/circles/join/REUNION26',
        canCreateOccasion: true,
        createdAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-10T10:00:00Z',
      },
      members: [
        {
          id: 'cm-1',
          circleId: 'circle-1',
          userId: 'u1',
          userName: 'Rohan',
          userEmail: 'rohan@snap.io',
          requestedName: 'Rohan',
          role: 'ADMIN',
          status: 'APPROVED',
          createdAt: '2026-12-10T10:00:00Z',
        },
        {
          id: 'cm-2',
          circleId: 'circle-1',
          userId: 'u2',
          userName: 'Ananya Verma',
          userEmail: 'ananya@snap.io',
          requestedName: 'Ananya Verma',
          note: 'Goa trip!',
          role: 'MEMBER',
          status: 'PENDING',
          createdAt: '2026-12-10T11:00:00Z',
        },
      ],
      occasions: [
        {
          id: 'occ-c1',
          name: 'Goa Villa Party',
          description: null,
          date: '2026-12-18T18:00:00Z',
          isExpired: false,
          accessCode: 'GOAVILLA',
          isActive: true,
          accentColor: '#b45309',
          photoCount: 12,
          faceProcessedCount: 12,
          userId: 'u1',
          creatorName: 'Rohan',
          isStudioTeam: true,
          role: 'OWNER',
          mediaToken: 'mt-1',
          previewPhotoIds: [],
          createdAt: '2026-12-10T12:00:00Z',
        },
      ],
      canCreateOccasion: true,
    });
    const listSpy = vi.spyOn(api.circles, 'list').mockResolvedValue({
      circles: [],
      invitations: [],
    });
    const chatSpy = vi.spyOn(api.circles, 'listMessages').mockResolvedValue({
      circleId: 'circle-1',
      circleName: 'College Reunion Crew',
      participantCount: 2,
      notificationsMuted: false,
      messages: [],
    });

    renderWithProviders(
      <Routes>
        <Route path="/circles/:circleId" element={<CircleDetailPage />} />
        <Route path="/occasions/new" element={<NewOccasionPage />} />
      </Routes>,
      '/circles/circle-1'
    );

    expect(
      await screen.findByRole('heading', { name: 'College Reunion Crew' })
    ).toBeInTheDocument();
    expect(screen.getByText('Goa Villa Party')).toBeInTheDocument();
    expect(screen.getByText('Pending Join Requests (1)')).toBeInTheDocument();

    const createBtn = screen.getByTestId('circle-create-occasion-btn');
    fireEvent.click(createBtn);

    expect(
      await screen.findByRole('heading', { name: 'Create Occasion in College Reunion Crew' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Restricted to College Reunion Crew only/i)).toBeInTheDocument();

    circleSpy.mockRestore();
    listSpy.mockRestore();
    chatSpy.mockRestore();
  });

  it('shows JoinCirclePage preview and Group members only message for 403 GuestGalleryPage', async () => {
    const previewSpy = vi.spyOn(api.circles, 'previewInvite').mockResolvedValue({
      circleId: 'circle-1',
      name: 'Family Vault',
      description: 'Private family events',
      accentColor: '#18181b',
      creatorName: 'Meera',
      memberCount: 5,
      occasionCount: 2,
      inviteCode: 'FAM2026',
      allowMemberOccasions: true,
      myMembership: null,
    });
    const gallerySpy = vi
      .spyOn(api.gallery, 'get')
      .mockRejectedValue(new ApiError(403, 'This occasion is restricted to members of its group.'));

    renderWithProviders(
      <Routes>
        <Route path="/circles/join/:inviteCode" element={<JoinCirclePage />} />
      </Routes>,
      '/circles/join/FAM2026'
    );

    expect(await screen.findByText('Family Vault')).toBeInTheDocument();
    expect(screen.getByText(/5 members · 2 occasions/i)).toBeInTheDocument();

    renderWithProviders(
      <Routes>
        <Route path="/gallery/:code" element={<GuestGalleryPage />} />
      </Routes>,
      '/gallery/PRIV01'
    );

    expect(await screen.findByText('Group members only')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign in with group account/i })).toBeInTheDocument();

    previewSpy.mockRestore();
    gallerySpy.mockRestore();
  });

  it('lets group members accept or decline with optional note and view who is attending', async () => {
    const respondSpy = vi
      .spyOn(api.occasions, 'respondRsvp')
      .mockResolvedValueOnce({
        occasionId: 'occ-rsvp-1',
        myStatus: 'DECLINED',
        myNote: 'Out of town this weekend',
        acceptedCount: 1,
        pendingCount: 0,
        declinedCount: 1,
        attendees: [
          {
            userId: 'u1',
            name: 'Rohan Kapoor',
            email: 'rohan@snap.io',
            isHost: true,
            status: 'ACCEPTED',
          },
        ],
        invitations: [
          {
            userId: 'u1',
            name: 'Rohan Kapoor',
            email: 'rohan@snap.io',
            isHost: true,
            status: 'ACCEPTED',
          },
          {
            userId: 'u2',
            name: 'Ananya Verma',
            email: 'ananya@snap.io',
            isHost: false,
            status: 'DECLINED',
            note: 'Out of town this weekend',
          },
        ],
      })
      .mockResolvedValueOnce({
        occasionId: 'occ-rsvp-1',
        myStatus: 'ACCEPTED',
        myNote: null,
        acceptedCount: 2,
        pendingCount: 0,
        declinedCount: 0,
        attendees: [
          {
            userId: 'u1',
            name: 'Rohan Kapoor',
            email: 'rohan@snap.io',
            isHost: true,
            status: 'ACCEPTED',
          },
          {
            userId: 'u2',
            name: 'Ananya Verma',
            email: 'ananya@snap.io',
            isHost: false,
            status: 'ACCEPTED',
          },
        ],
        invitations: [
          {
            userId: 'u1',
            name: 'Rohan Kapoor',
            email: 'rohan@snap.io',
            isHost: true,
            status: 'ACCEPTED',
          },
          {
            userId: 'u2',
            name: 'Ananya Verma',
            email: 'ananya@snap.io',
            isHost: false,
            status: 'ACCEPTED',
          },
        ],
      });

    renderWithProviders(
      <OccasionRsvpWidget
        occasionId="occ-rsvp-1"
        rsvp={{
          occasionId: 'occ-rsvp-1',
          myStatus: 'PENDING',
          acceptedCount: 1,
          pendingCount: 1,
          declinedCount: 0,
          attendees: [
            {
              userId: 'u1',
              name: 'Rohan Kapoor',
              email: 'rohan@snap.io',
              isHost: true,
              status: 'ACCEPTED',
            },
          ],
          invitations: [
            {
              userId: 'u1',
              name: 'Rohan Kapoor',
              email: 'rohan@snap.io',
              isHost: true,
              status: 'ACCEPTED',
            },
            {
              userId: 'u2',
              name: 'Ananya Verma',
              email: 'ananya@snap.io',
              isHost: false,
              status: 'PENDING',
            },
          ],
        }}
      />
    );

    expect(screen.getByText('Attending (1)')).toBeInTheDocument();
    expect(screen.getByText('Rohan Kapoor')).toBeInTheDocument();

    // Decline with optional note
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    fireEvent.change(screen.getByLabelText('Optional decline note'), {
      target: { value: 'Out of town this weekend' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm decline' }));

    await waitFor(() =>
      expect(respondSpy).toHaveBeenCalledWith(
        'occ-rsvp-1',
        'DECLINED',
        'Out of town this weekend'
      )
    );
    expect(await screen.findByText(/Your note: “Out of town this weekend”/i)).toBeInTheDocument();

    // Switch back to Accept
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(respondSpy).toHaveBeenCalledWith('occ-rsvp-1', 'ACCEPTED', null));
    expect(await screen.findByText('Attending (2)')).toBeInTheDocument();
    expect(screen.getByText('Ananya Verma')).toBeInTheDocument();

    respondSpy.mockRestore();
  });

  it('renders unified CircleChatPanel in CircleDetailPage with OCCASION_INVITE card, RSVP, and mute toggle', async () => {
    const circleSpy = vi.spyOn(api.circles, 'get').mockResolvedValue({
      circle: {
        id: 'circle-chat-1',
        name: 'Goa Gang',
        description: 'Beach house weekends',
        accentColor: '#b45309',
        allowMemberOccasions: true,
        createdById: 'u1',
        creatorName: 'Rohan',
        myRole: 'ADMIN',
        myStatus: 'APPROVED',
        memberCount: 3,
        pendingCount: 0,
        occasionCount: 1,
        messageCount: 1,
        inviteCode: 'GOA2026',
        inviteUrl: 'https://app.snapshare.io/circles/join/GOA2026',
        canCreateOccasion: true,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
      },
      members: [],
      occasions: [],
      canCreateOccasion: true,
    });
    const chatSpy = vi.spyOn(api.circles, 'listMessages').mockResolvedValue({
      circleId: 'circle-chat-1',
      circleName: 'Goa Gang',
      participantCount: 3,
      notificationsMuted: false,
      messages: [
        {
          id: 'msg-invite-1',
          circleId: 'circle-chat-1',
          userId: 'u1',
          senderName: 'Rohan Kapoor',
          senderRole: 'ADMIN',
          messageType: 'OCCASION_INVITE',
          body: '🎉 Rohan Kapoor invited the group to "Beach Sunset Party" — tap below to RSVP!',
          occasionId: 'occ-sun-1',
          occasion: {
            id: 'occ-sun-1',
            name: 'Beach Sunset Party',
            date: '2026-12-20T17:30:00Z',
            venueName: 'Vagator Cliff',
            accentColor: '#C85A32',
            accessCode: 'SUNSET26',
            photoCount: 12,
            isExpired: false,
            rsvp: {
              occasionId: 'occ-sun-1',
              myStatus: 'PENDING',
              acceptedCount: 1,
              pendingCount: 2,
              declinedCount: 0,
              attendees: [
                {
                  userId: 'u1',
                  name: 'Rohan Kapoor',
                  email: 'rohan@snap.io',
                  isHost: true,
                  status: 'ACCEPTED',
                },
              ],
              invitations: [],
            },
          },
          isMine: false,
          canDelete: true,
          createdAt: '2026-12-10T10:00:00Z',
        },
      ],
    });
    const muteSpy = vi
      .spyOn(api.circles, 'setNotificationPreference')
      .mockResolvedValue({ circleId: 'circle-chat-1', muted: true });

    renderWithProviders(
      <Routes>
        <Route path="/circles/:circleId" element={<CircleDetailPage />} />
      </Routes>,
      '/circles/circle-chat-1?tab=chat'
    );

    expect(await screen.findByText('Beach Sunset Party')).toBeInTheDocument();
    expect(screen.getByText(/Vagator Cliff/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Photos/i })).toHaveAttribute(
      'href',
      '/groups/occ-sun-1'
    );

    fireEvent.click(screen.getByRole('button', { name: /Mute alerts/i }));
    await waitFor(() => expect(muteSpy).toHaveBeenCalledWith('circle-chat-1', true));

    circleSpy.mockRestore();
    chatSpy.mockRestore();
    muteSpy.mockRestore();
  });

  it('draws face reticles on matched photos and toggles Face Box in FaceScanSection lightbox', async () => {
    const matchSpy = vi.spyOn(api.faces, 'matchGuestSelfieImage').mockResolvedValue({
      occasionId: 'occ-scan-1',
      sensitivity: 'balanced',
      threshold: 0.56,
      matchToken: 'tok-scan-1',
      indexedPhotoCount: 12,
      totalPhotoCount: 12,
      matches: [
        {
          id: 'pm-1',
          fileName: 'sangeet-riya.jpg',
          width: 1000,
          height: 1000,
          distance: 0.22,
          confidence: 97,
          matchedFace: { x: 0.25, y: 0.2, width: 0.3, height: 0.3 },
          thumbnailUrl: '/api/v1/photos/pm-1/serve?type=thumb',
          serveUrl: '/api/v1/photos/pm-1/serve',
          createdAt: '2026-12-10T10:00:00Z',
        },
        {
          id: 'pm-2',
          fileName: 'mandap-riya.jpg',
          width: 1200,
          height: 800,
          distance: 0.28,
          confidence: 94,
          matchedFace: { x: 0.4, y: 0.15, width: 0.2, height: 0.3 },
          thumbnailUrl: '/api/v1/photos/pm-2/serve?type=thumb',
          serveUrl: '/api/v1/photos/pm-2/serve',
          createdAt: '2026-12-10T10:05:00Z',
        },
      ],
    });

    const { container } = renderWithProviders(
      <FaceScanSection
        accessCode="RETICLE1"
        accentColor="#C85A32"
        indexedPhotoCount={12}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    const selfieFile = new File(['fake-jpg'], 'selfie.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [selfieFile] } });

    expect(await screen.findByText('Your Matched Photos (2)')).toBeInTheDocument();
    expect(screen.getAllByTestId('face-reticle-box')).toHaveLength(2);
    expect(screen.getByText('97% match')).toBeInTheDocument();

    fireEvent.click(screen.getByAltText('sangeet-riya.jpg'));
    expect(await screen.findByRole('button', { name: 'Hide Face Box' })).toBeInTheDocument();
    expect(screen.getAllByTestId('face-reticle-box')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Hide Face Box' }));
    expect(screen.queryByTestId('face-reticle-box')).not.toBeInTheDocument();

    matchSpy.mockRestore();
  });

  it('filters and highlights matched person faces in GroupGalleryPage PeopleFilterBar', async () => {
    const gallerySpy = vi.spyOn(api.groups, 'getGallery').mockResolvedValue({
      id: 'occ-grp-faces',
      name: 'Riya & Kabir Reception',
      description: 'Night celebrations',
      date: '2027-01-15T18:00:00Z',
      expiresAt: '2027-01-25T18:00:00Z',
      isExpired: false,
      accessCode: 'PARTY99',
      brandName: 'SnapShare Studio',
      accentColor: '#C85A32',
      logoUrl: null,
      photographerBio: null,
      photoCount: 2,
      faceProcessedCount: 2,
      mediaToken: 'grp-media-tok',
      isStudioTeam: false,
      membership: {
        id: 'gm-1',
        occasionId: 'occ-grp-faces',
        userId: 'u-riya',
        userName: 'Riya',
        userEmail: 'riya@example.com',
        requestedName: 'Riya',
        note: null,
        status: 'APPROVED',
        createdAt: '2026-12-10T10:00:00Z',
        reviewedAt: '2026-12-10T10:01:00Z',
      },
      smartAlbums: [
        {
          id: 'alb-riya',
          occasionId: 'occ-grp-faces',
          name: 'Riya',
          type: 'PERSON',
          coverPhotoId: 'p-riya',
          coverUrl: '/api/v1/photos/p-riya/serve?type=thumb',
          faceBox: { x: 0.2, y: 0.2, width: 0.25, height: 0.25 },
          faceBoxesByPhoto: {
            'p-riya': { x: 0.2, y: 0.2, width: 0.25, height: 0.25 },
          },
          confidenceByPhoto: { 'p-riya': 98 },
          photoCount: 1,
          photoIds: ['p-riya'],
          createdAt: '2026-12-10T10:00:00Z',
        },
        {
          id: 'alb-kabir',
          occasionId: 'occ-grp-faces',
          name: 'Kabir',
          type: 'PERSON',
          coverPhotoId: 'p-kabir',
          coverUrl: '/api/v1/photos/p-kabir/serve?type=thumb',
          faceBox: { x: 0.4, y: 0.2, width: 0.2, height: 0.2 },
          faceBoxesByPhoto: {
            'p-kabir': { x: 0.4, y: 0.2, width: 0.2, height: 0.2 },
          },
          confidenceByPhoto: { 'p-kabir': 95 },
          photoCount: 1,
          photoIds: ['p-kabir'],
          createdAt: '2026-12-10T10:00:00Z',
        },
      ],
      photos: [
        {
          id: 'p-riya',
          fileName: 'riya-portrait.jpg',
          width: 1000,
          height: 1000,
          faceProcessed: true,
          faceCount: 1,
          thumbnailUrl: '/api/v1/photos/p-riya/serve?type=thumb',
          serveUrl: '/api/v1/photos/p-riya/serve',
          createdAt: '2026-12-10T10:00:00Z',
        },
        {
          id: 'p-kabir',
          fileName: 'kabir-toast.jpg',
          width: 1000,
          height: 1000,
          faceProcessed: true,
          faceCount: 1,
          thumbnailUrl: '/api/v1/photos/p-kabir/serve?type=thumb',
          serveUrl: '/api/v1/photos/p-kabir/serve',
          createdAt: '2026-12-10T10:02:00Z',
        },
      ],
    });

    renderWithProviders(
      <Routes>
        <Route path="/groups/:occasionId" element={<GroupGalleryPage />} />
      </Routes>,
      '/groups/occ-grp-faces'
    );

    expect(await screen.findByTestId('people-filter-bar')).toBeInTheDocument();
    expect(screen.getByText('Riya')).toBeInTheDocument();
    expect(screen.getByText('Kabir')).toBeInTheDocument();
    expect(screen.getByText('Show all (2)')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Riya'));
    expect(await screen.findByText('98% match')).toBeInTheDocument();
    expect(screen.getAllByTestId('face-reticle-box')).toHaveLength(1);
    expect(screen.getByText('kabir-toast.jpg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Only \(1\)/i }));
    expect(screen.queryByText('kabir-toast.jpg')).not.toBeInTheDocument();
    expect(screen.getByText('riya-portrait.jpg')).toBeInTheDocument();

    // Switch back to Show all and toggle individual person's photos cleanly
    fireEvent.click(screen.getByText('Show all (2)'));
    expect(screen.getByText('kabir-toast.jpg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select Riya photos' }));
    expect(await screen.findByText('1 selected')).toBeInTheDocument();

    // Opening a photo in fullscreen uses display transcode URL (?type=display)
    fireEvent.click(screen.getByAltText('riya-portrait.jpg'));
    const lightboxImgs = screen.getAllByAltText('riya-portrait.jpg');
    const fullscreenImg = lightboxImgs[lightboxImgs.length - 1] as HTMLImageElement;
    expect(fullscreenImg.src).toContain('type=display');

    gallerySpy.mockRestore();
  });

  it('watches a tethered camera folder on LiveFolderSyncPanel and skips RAW + baseline files', async () => {
    const olderShot = new File(['old-bytes'], 'OLD_001.jpg', {
      type: 'image/jpeg',
      lastModified: Date.now() - 60_000,
    });
    const rawSidecar = new File(['raw-bytes'], 'IMG_9001.CR3', {
      type: 'application/octet-stream',
      lastModified: Date.now() - 5_000,
    });

    const folderEntries: Array<{ kind: 'file'; name: string; getFile: () => Promise<File> }> = [
      { kind: 'file', name: 'OLD_001.jpg', getFile: async () => olderShot },
      { kind: 'file', name: 'IMG_9001.CR3', getFile: async () => rawSidecar },
    ];

    const originalPicker = (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi.fn(async () => ({
      kind: 'directory' as const,
      name: 'Sony_Tether',
      values: async function* () {
        for (const item of folderEntries) {
          yield item;
        }
      },
    }));

    const presignSpy = vi
      .spyOn(api.photos, 'presignUploads')
      .mockRejectedValue(new ApiError(501, 'Not configured'));
    const uploadSpy = vi.spyOn(api.photos, 'uploadMultipart').mockResolvedValue({
      uploaded: [
        {
          id: 'p-live-1',
          fileName: 'IMG_9002.jpg',
          fileSize: 24,
          mimeType: 'image/jpeg',
          width: 1200,
          height: 800,
          faceProcessed: false,
          faceCount: 0,
          occasionId: 'occ-live-1',
          uploadedById: 'u1',
          thumbnailUrl: '/api/v1/photos/p-live-1/serve?type=thumb',
          serveUrl: '/api/v1/photos/p-live-1/serve',
          createdAt: '2026-12-14T18:00:00Z',
        },
      ],
      errors: [],
      mediaToken: 'live-tok',
    });

    const uploadedCallback = vi.fn();
    const batchFinished = vi.fn();

    try {
      renderWithProviders(
        <LiveFolderSyncPanel
          occasionId="occ-live-1"
          autoIndex={true}
          existingFileNames={[]}
          onPhotoUploaded={uploadedCallback}
          onSyncBatchFinished={batchFinished}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Watch camera folder/i }));
      expect(await screen.findByTestId('live-folder-sync-active')).toBeInTheDocument();
      expect(screen.getByText('Sony_Tether')).toBeInTheDocument();
      expect(uploadSpy).not.toHaveBeenCalled();

      // Simulate camera writing a fresh JPEG, then size stabilizing across two directory checks
      const liveJpeg = new File(['fresh-dslr-jpeg-payload!'], 'IMG_9002.jpg', {
        type: 'image/jpeg',
        lastModified: Date.now() + 100,
      });
      folderEntries.push({ kind: 'file', name: 'IMG_9002.jpg', getFile: async () => liveJpeg });

      fireEvent.click(screen.getByRole('button', { name: /Scan now/i }));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(uploadSpy).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: /Scan now/i }));

      await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1));
      expect(uploadedCallback).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'p-live-1', fileName: 'IMG_9002.jpg' }),
        liveJpeg,
        'live-tok'
      );
      expect(await screen.findByText(/1 uploaded/i)).toBeInTheDocument();
      expect(screen.getByText(/1 RAW\/sidecar kept local/i)).toBeInTheDocument();

      // Copying a Finder/SD photo with an older capture timestamp into the folder must STILL upload!
      const copiedOlderTimestampShot = new File(['copied-sd-jpeg!'], 'SD_9003.jpg', {
        type: 'image/jpeg',
        lastModified: Date.now() - 3_600_000,
      });
      folderEntries.push({
        kind: 'file',
        name: 'SD_9003.jpg',
        getFile: async () => copiedOlderTimestampShot,
      });
      fireEvent.click(screen.getByRole('button', { name: /Scan now/i }));
      await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(2));

      fireEvent.click(screen.getByRole('button', { name: /Stop/i }));
      expect(screen.queryByTestId('live-folder-sync-active')).not.toBeInTheDocument();
    } finally {
      (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = originalPicker;
      presignSpy.mockRestore();
      uploadSpy.mockRestore();
    }
  });

  it('keeps LiveFolderSyncPanel running across tab switches and shows synced photos immediately in OccasionDetailPage', async () => {
    await tokenStorage.setTokens({
      accessToken: 'studio-access',
      refreshToken: 'studio-refresh',
    });
    const folderEntries: Array<{ kind: 'file'; name: string; getFile: () => Promise<File> }> = [];
    const originalPicker = (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi.fn(async () => ({
      kind: 'directory' as const,
      name: 'Wedding_SD_Live',
      values: async function* () {
        for (const item of folderEntries) {
          yield item;
        }
      },
    }));

    const meSpy = vi.spyOn(api.auth, 'me').mockResolvedValue({
      id: 'u1',
      name: 'Aarav Studio',
      email: 'aarav@studio.test',
      createdAt: '2026-12-01T10:00:00Z',
    });
    const occSpy = vi.spyOn(api.occasions, 'get').mockResolvedValue({
      id: 'occ-live-tabs',
      name: 'Live Sync Wedding',
      description: null,
      venueName: null,
      venueAddress: null,
      venueLat: null,
      venueLng: null,
      venuePlaceId: null,
      venueMapUrl: null,
      date: '2027-02-01T18:00:00Z',
      durationDays: 7,
      expiresAt: '2027-02-08T18:00:00Z',
      isExpired: false,
      notificationAt: null,
      notificationMessage: null,
      notificationSentAt: null,
      accessCode: 'LIVE88',
      groupInviteCode: 'GRP88',
      isActive: true,
      brandName: null,
      accentColor: '#18181b',
      logoUrl: null,
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      circleId: null,
      circleName: null,
      groupRestricted: false,
      userId: 'u1',
      role: 'OWNER',
      isOwner: true,
      photoCount: 0,
      faceProcessedCount: 0,
      collaboratorCount: 0,
      pendingGroupRequestCount: 0,
      previewThumbnailUrls: [],
      mediaToken: null,
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    });
    const serverPhotos: Array<{
      id: string;
      fileName: string;
      fileSize: number;
      mimeType: string;
      width: number;
      height: number;
      faceProcessed: boolean;
      faceCount: number;
      occasionId: string;
      uploadedById: string;
      thumbnailUrl: string;
      serveUrl: string;
      createdAt: string;
    }> = [];
    const listSpy = vi.spyOn(api.photos, 'list').mockImplementation(async () => ({
      photos: [...serverPhotos],
      total: serverPhotos.length,
      indexedCount: 0,
      unindexedCount: serverPhotos.length,
      mediaToken: serverPhotos.length > 0 ? 'live-media-tok' : null,
    }));
    const albumsSpy = vi.spyOn(api.albums, 'list').mockResolvedValue([]);
    const statusSpy = vi.spyOn(api.faces, 'getIndexStatus').mockResolvedValue({
      occasionId: 'occ-live-tabs',
      totalPhotos: 0,
      indexedPhotos: 0,
      queuedJobs: 0,
      runningJobs: 0,
      completedJobs: 0,
      failedJobs: 0,
      jobs: [],
    });
    const ftpSpy = vi.spyOn(api.occasions, 'getFtpConfig').mockResolvedValue({
      configured: false,
      occasionId: 'occ-live-tabs',
      enabled: false,
      autoIndex: true,
      ignoreRawFiles: true,
      host: 'localhost',
      port: 2121,
      ftpEnabled: false,
      serverRunning: false,
      tlsSupported: false,
      username: null,
      password: null,
      ftpUrl: null,
      ingestPushUrl: 'http://localhost:8000/api/v1/ingest/ftp-push',
      uploadedCount: 0,
      rawSkippedCount: 0,
      failedCount: 0,
      lastFileName: null,
      lastUploadAt: null,
    });
    const presignSpy = vi
      .spyOn(api.photos, 'presignUploads')
      .mockRejectedValue(new ApiError(501, 'Not configured'));
    const uploadSpy = vi.spyOn(api.photos, 'uploadMultipart').mockImplementation(async () => {
      const created = {
        id: 'p-live-immediate-1',
        fileName: 'IMG_LIVE_99.jpg',
        fileSize: 42,
        mimeType: 'image/jpeg',
        width: 1200,
        height: 800,
        faceProcessed: false,
        faceCount: 0,
        occasionId: 'occ-live-tabs',
        uploadedById: 'u1',
        thumbnailUrl: '/api/v1/photos/p-live-immediate-1/serve?type=thumb',
        serveUrl: '/api/v1/photos/p-live-immediate-1/serve',
        createdAt: '2026-12-14T19:00:00Z',
      };
      serverPhotos.unshift(created);
      return {
        uploaded: [created],
        errors: [],
        mediaToken: 'live-media-tok',
      };
    });

    try {
      renderWithProviders(
        <Routes>
          <Route path="/occasions/:id" element={<OccasionDetailPage />} />
        </Routes>,
        '/occasions/occ-live-tabs'
      );

      fireEvent.click(await screen.findByRole('button', { name: /Watch camera folder/i }));
      expect(await screen.findByTestId('live-folder-sync-active')).toBeInTheDocument();
      expect(screen.getByTestId('catalog-tab-live-indicator')).toHaveTextContent('Live');

      // Switch away from Catalog tab -> Smart Albums tab; indicator stays visible on Catalog tab!
      fireEvent.click(screen.getByRole('button', { name: /Smart Albums/i }));
      expect(screen.getByTestId('catalog-tab-live-indicator')).toHaveTextContent('Live');

      // Add a copied SD photo while on the Smart Albums tab and verify live watcher still uploads it
      const copiedShot = new File(['live-jpeg-payload'], 'IMG_LIVE_99.jpg', {
        type: 'image/jpeg',
        lastModified: Date.now() - 5000,
      });
      folderEntries.push({ kind: 'file', name: 'IMG_LIVE_99.jpg', getFile: async () => copiedShot });

      await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1), { timeout: 3500 });

      // Return to Catalog tab -> live sync is STILL active (not stopped!) and the uploaded photo is immediately visible
      fireEvent.click(screen.getByRole('button', { name: /Catalog/i }));
      expect(screen.getByTestId('live-folder-sync-active')).toBeInTheDocument();
      expect(await screen.findByText('IMG_LIVE_99.jpg')).toBeInTheDocument();
    } finally {
      (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = originalPicker;
      await tokenStorage.clearTokens();
      meSpy.mockRestore();
      occSpy.mockRestore();
      listSpy.mockRestore();
      albumsSpy.mockRestore();
      statusSpy.mockRestore();
      ftpSpy.mockRestore();
      presignSpy.mockRestore();
      uploadSpy.mockRestore();
    }
  });

  it('falls back cleanly when a PeopleFilterBar face avatar fails to load', () => {
    renderWithProviders(
      <PeopleFilterBar
        albums={[
          {
            id: 'alb-broken-1',
            occasionId: 'occ-1',
            name: 'Guest 1',
            type: 'PERSON',
            coverPhotoId: 'missing-photo',
            coverUrl: '/api/v1/photos/missing-photo/serve?type=thumb',
            faceBox: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 },
            photoCount: 3,
            photoIds: ['p1', 'p2', 'p3'],
            createdAt: '2026-12-14T10:00:00Z',
          },
        ]}
        mediaToken="tok"
        totalPhotoCount={3}
        selectedPersonId={null}
        onSelectPerson={() => {}}
        filterMode="highlight"
        onFilterModeChange={() => {}}
      />
    );

    const img = screen.getByAltText('Guest 1');
    fireEvent.error(img);
    expect(screen.queryByAltText('Guest 1')).not.toBeInTheDocument();
    expect(screen.getByText('Guest 1')).toBeInTheDocument();
  });

  it('provisions, pauses, and rotates Direct Camera FTP credentials in CameraFtpPanel', async () => {
    const getFtpSpy = vi.spyOn(api.occasions, 'getFtpConfig').mockResolvedValue({
      configured: false,
      occasionId: 'occ-ftp-1',
      enabled: false,
      autoIndex: true,
      ignoreRawFiles: true,
      host: 'ftp.snapshare.test',
      port: 2121,
      ftpEnabled: true,
      serverRunning: true,
      tlsSupported: false,
      username: null,
      password: null,
      ftpUrl: null,
      ingestPushUrl: 'https://api.snapshare.test/api/v1/ingest/ftp-push',
      uploadedCount: 0,
      rawSkippedCount: 0,
      failedCount: 0,
      lastFileName: null,
      lastUploadAt: null,
    });
    const setupFtpSpy = vi.spyOn(api.occasions, 'setupFtp').mockResolvedValue({
      configured: true,
      occasionId: 'occ-ftp-1',
      enabled: true,
      autoIndex: true,
      ignoreRawFiles: true,
      host: 'ftp.snapshare.test',
      port: 2121,
      ftpEnabled: true,
      serverRunning: true,
      tlsSupported: false,
      username: 'cam-abc123',
      password: 'K7P9W3M2XA',
      ftpUrl: 'ftp://ftp.snapshare.test:2121',
      ingestPushUrl: 'https://api.snapshare.test/api/v1/ingest/ftp-push',
      uploadedCount: 0,
      rawSkippedCount: 0,
      failedCount: 0,
      lastFileName: null,
      lastUploadAt: null,
    });
    const rotateSpy = vi.spyOn(api.occasions, 'rotateFtpPassword').mockResolvedValue({
      configured: true,
      occasionId: 'occ-ftp-1',
      enabled: true,
      autoIndex: true,
      ignoreRawFiles: true,
      host: 'ftp.snapshare.test',
      port: 2121,
      ftpEnabled: true,
      serverRunning: true,
      tlsSupported: false,
      username: 'cam-abc123',
      password: 'Z8Q2N4T6RM',
      ftpUrl: 'ftp://ftp.snapshare.test:2121',
      ingestPushUrl: 'https://api.snapshare.test/api/v1/ingest/ftp-push',
      uploadedCount: 0,
      rawSkippedCount: 0,
      failedCount: 0,
      lastFileName: null,
      lastUploadAt: null,
    });

    const onNewPhotos = vi.fn();
    try {
      renderWithProviders(
        <CameraFtpPanel occasionId="occ-ftp-1" onNewCameraPhotos={onNewPhotos} />
      );

      const enableBtn = await screen.findByRole('button', { name: /Enable Camera FTP/i });
      fireEvent.click(enableBtn);

      expect(await screen.findByTestId('camera-ftp-active')).toBeInTheDocument();
      expect(screen.getAllByText('ftp.snapshare.test').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('cam-abc123')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Canon/i }));
      expect(screen.getByText(/Automatic Image Transfer/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Rotate password/i }));
      await waitFor(() => expect(rotateSpy).toHaveBeenCalledTimes(1));
      expect(screen.getByText('Z8Q2N4T6RM')).toBeInTheDocument();
    } finally {
      getFtpSpy.mockRestore();
      setupFtpSpy.mockRestore();
      rotateSpy.mockRestore();
    }
  });
});
