import { ApiError } from '@snapshare/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import PhotoUploader from '@/components/PhotoUploader';
import { AuthProvider } from '@/contexts/AuthContext';
import DashboardPage from '@/pages/DashboardPage';
import GuestGalleryPage from '@/pages/GuestGalleryPage';
import HomePage from '@/pages/HomePage';
import NewOccasionPage from '@/pages/NewOccasionPage';
import { api } from '@/lib/api';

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

    expect(
      await screen.findByText(/One QR code for guests to find every photo they are in/i)
    ).toBeInTheDocument();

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

  it('switches interactive guest preview personas on HomePage', async () => {
    renderWithProviders(<HomePage />);

    expect(await screen.findByText('Unlocked 3 photos for Riya')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Kabir/i }));
    expect(await screen.findByText('Unlocked 3 photos for Kabir')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Show all \(6\)/i }));
    expect(await screen.findByText('Showing all 6 sample event photos')).toBeInTheDocument();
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

    renderWithProviders(<DashboardPage />);

    expect(await screen.findByText('Aarav & Tara Reception')).toBeInTheDocument();
    expect(screen.getByText('1 occasion · 6 photos · 100% face-indexed')).toBeInTheDocument();
    const coverImg = screen.getByAltText('Aarav & Tara Reception cover') as HTMLImageElement;
    expect(coverImg.src).toContain('/api/v1/photos/a1/serve?type=thumb');
    expect(coverImg.src).toContain('token=dash-mt');

    occSpy.mockRestore();
    collabSpy.mockRestore();
  });

  it('lets photographer pick occasion expiry duration on NewOccasionPage counted from event date', async () => {
    const createSpy = vi.spyOn(api.occasions, 'create').mockResolvedValue({
      id: 'occ-new-1',
      name: 'Winter Gala',
      description: null,
      date: '2026-12-10T12:00:00Z',
      durationDays: 3,
      expiresAt: '2026-12-13T12:00:00Z',
      isExpired: false,
      accessCode: 'WG2026',
      isActive: true,
      userId: 'user-1',
      brandName: null,
      logoUrl: null,
      accentColor: '#18181b',
      photographerBio: null,
      slideshowEnabled: false,
      slideshowInterval: 5,
      createdAt: '2026-12-07T10:00:00Z',
      updatedAt: '2026-12-07T10:00:00Z',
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
      target: { value: '2026-12-10' },
    });

    fireEvent.click(screen.getByRole('button', { name: '4 days' }));
    expect(screen.getByText('Expires Dec 14, 2026')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Custom expiry days'), {
      target: { value: '3' },
    });
    expect(screen.getByText('Expires Dec 13, 2026')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create occasion/i }));

    expect(await screen.findByText('Created Studio View')).toBeInTheDocument();
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Winter Gala',
        date: '2026-12-10T12:00:00.000Z',
        durationDays: 3,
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
});
