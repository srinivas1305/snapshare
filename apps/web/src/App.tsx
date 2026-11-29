import { Route, Routes } from 'react-router-dom';
import Navbar from '@/components/Navbar';
import ProtectedRoute from '@/components/ProtectedRoute';
import DashboardPage from '@/pages/DashboardPage';
import DeliveryPackPage from '@/pages/DeliveryPackPage';
import GuestGalleryPage from '@/pages/GuestGalleryPage';
import HomePage from '@/pages/HomePage';
import LoginPage from '@/pages/LoginPage';
import NewOccasionPage from '@/pages/NewOccasionPage';
import OccasionDetailPage from '@/pages/OccasionDetailPage';
import RegisterPage from '@/pages/RegisterPage';
import SlideshowPage from '@/pages/SlideshowPage';

export default function App() {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/occasions/new"
            element={
              <ProtectedRoute>
                <NewOccasionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/occasions/:id"
            element={
              <ProtectedRoute>
                <OccasionDetailPage />
              </ProtectedRoute>
            }
          />
          <Route path="/gallery/:code" element={<GuestGalleryPage />} />
          <Route path="/gallery/:code/slideshow" element={<SlideshowPage />} />
          <Route path="/gallery/:code/delivery/:deliveryId" element={<DeliveryPackPage />} />
        </Routes>
      </main>
    </div>
  );
}
