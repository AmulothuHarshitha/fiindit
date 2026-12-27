import React from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { AppLayout } from "./components/layout/AppLayout";
import { ProtectedRoute } from "./components/layout/ProtectedRoute";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ReportLostPage } from "./pages/ReportLostPage";
import { ReportFoundPage } from "./pages/ReportFoundPage";
import { MyReportsPage } from "./pages/MyReportsPage";
import { ItemDetailsPage } from "./pages/ItemDetailsPage";
import { SearchItemsPage } from "./pages/SearchItemsPage";
import { MatchDetailsPage } from "./pages/MatchDetailsPage";
import { MatchChatPage } from "./pages/MatchChatPage";
import { LostItemInboxPage } from "./pages/LostItemInboxPage";
import { ChatHubPage } from "./pages/ChatHubPage";
import { HelpSupportPage } from "./pages/HelpSupportPage";
import { VerificationPage } from "./pages/VerificationPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { RecoveryPointsPage } from "./pages/RecoveryPointsPage";
import { RecoveryPointDetailPage } from "./pages/RecoveryPointDetailPage";
import { ProfilePage } from "./pages/ProfilePage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";
import { NotFoundPage } from "./pages/NotFoundPage";

export const AppRoutes: React.FC = () => (
  <Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />

    <Route
      element={
        <ProtectedRoute>
          <AppLayout />
        </ProtectedRoute>
      }
    >
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/report-lost" element={<ReportLostPage />} />
      <Route path="/report-found" element={<ReportFoundPage />} />
      <Route path="/my-reports" element={<MyReportsPage />} />
      <Route path="/items/:itemId" element={<ItemDetailsPage />} />
      <Route path="/search" element={<SearchItemsPage />} />
      <Route path="/inbox" element={<LostItemInboxPage />} />
      <Route path="/inbox/:lostItemId" element={<LostItemInboxPage />} />
      <Route path="/matches/:matchId" element={<MatchDetailsPage />} />
      <Route path="/matches/:matchId/chat" element={<MatchChatPage />} />
      <Route path="/chat" element={<ChatHubPage />} />
      <Route path="/help" element={<HelpSupportPage />} />
      <Route path="/verification/:matchId" element={<VerificationPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/recovery-points" element={<RecoveryPointsPage />} />
      <Route path="/profile" element={<ProfilePage />} />
      <Route
        path="/admin"
        element={
          <ProtectedRoute requireAdmin>
            <AdminDashboardPage />
          </ProtectedRoute>
        }
      />
    </Route>

    {/* Public QR destination page: shows public desk info only; handover coordination requires authenticated participant */}
    <Route path="/recovery-points/:pointId" element={<RecoveryPointDetailPage />} />

    <Route path="*" element={<NotFoundPage />} />
  </Routes>
);

export const App: React.FC = () => (
  <AuthProvider>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </AuthProvider>
);

export default App;
