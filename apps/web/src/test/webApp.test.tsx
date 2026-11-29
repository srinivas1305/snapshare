import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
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
});
