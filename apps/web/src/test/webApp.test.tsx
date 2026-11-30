import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import PhotoUploader from '@/components/PhotoUploader';
import { AuthProvider } from '@/contexts/AuthContext';
import GuestGalleryPage from '@/pages/GuestGalleryPage';
import HomePage from '@/pages/HomePage';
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
});
