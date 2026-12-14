import { administrativeRole, administrativeDestination } from './utils/administrativeAccount.ts';
import { lazy } from 'react';
import { AsyncContent } from './components/AsyncContent.tsx';
import { NotificationActionNotice } from './components/NotificationActionNotice.tsx';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { INITIAL_PASSWORD_PATH, initialPasswordChangeRequired } from './utils/authSession.ts';
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((module) => ({ default: module.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((module) => ({ default: module.RegisterPage })),
);
const InvestorProfilePage = lazy(() =>
  import('./pages/InvestorProfilePage').then((module) => ({ default: module.InvestorProfilePage })),
);
const InvestorDashboardPage = lazy(() =>
  import('./pages/InvestorDashboardPage').then((module) => ({
    default: module.InvestorDashboardPage,
  })),
);
const EntrepreneurProfilePage = lazy(() =>
  import('./pages/EntrepreneurProfilePage').then((module) => ({
    default: module.EntrepreneurProfilePage,
  })),
);
const MyCampaignsPage = lazy(() =>
  import('./pages/MyCampaignsPage').then((module) => ({ default: module.MyCampaignsPage })),
);
const ExploreCampaignsPage = lazy(() =>
  import('./pages/ExploreCampaignsPage').then((module) => ({
    default: module.ExploreCampaignsPage,
  })),
);
const CampaignDetailPage = lazy(() =>
  import('./pages/CampaignDetailPage').then((module) => ({ default: module.CampaignDetailPage })),
);
const ChatPage = lazy(() =>
  import('./pages/ChatPage').then((module) => ({ default: module.ChatPage })),
);
const AdminDashboardPage = lazy(() =>
  import('./pages/admin/AdminDashboardPage').then((module) => ({
    default: module.AdminDashboardPage,
  })),
);
const SuperAdminDashboardPage = lazy(() =>
  import('./pages/admin/SuperAdminDashboardPage').then((module) => ({
    default: module.SuperAdminDashboardPage,
  })),
);
const CampaignReviewPage = lazy(() =>
  import('./pages/admin/CampaignReviewPage').then((module) => ({
    default: module.CampaignReviewPage,
  })),
);
const AdminUsersPage = lazy(() =>
  import('./pages/admin/AdminUsersPage').then((module) => ({ default: module.AdminUsersPage })),
);
const AdminCampaignsPage = lazy(() =>
  import('./pages/admin/AdminCampaignsPage').then((module) => ({
    default: module.AdminCampaignsPage,
  })),
);
const AdminKycPage = lazy(() =>
  import('./pages/admin/AdminKycPage').then((module) => ({ default: module.AdminKycPage })),
);
const AdminExpensesAuditPage = lazy(() =>
  import('./pages/admin/AdminExpensesAuditPage').then((module) => ({
    default: module.AdminExpensesAuditPage,
  })),
);
const PitchFeedPage = lazy(() =>
  import('./pages/PitchFeedPage').then((module) => ({ default: module.PitchFeedPage })),
);
const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((module) => ({ default: module.LandingPage })),
);
const OAuthCallbackPage = lazy(() =>
  import('./pages/OAuthCallbackPage').then((module) => ({ default: module.OAuthCallbackPage })),
);
const AccountSettingsPage = lazy(() =>
  import('./pages/AccountSettingsPage').then((module) => ({ default: module.AccountSettingsPage })),
);
const InitialPasswordPage = lazy(() =>
  import('./pages/InitialPasswordPage').then(module => ({ default: module.InitialPasswordPage })),
);
const SavedCampaignsPage = lazy(() =>
  import('./pages/SavedCampaignsPage').then(module => ({ default: module.SavedCampaignsPage })),
);
const CampaignInvitationsPage = lazy(() =>
  import('./pages/CampaignInvitationsPage').then(module => ({ default: module.CampaignInvitationsPage })),
);
const CampaignTeamPage = lazy(() =>
  import('./pages/CampaignTeamPage').then(module => ({ default: module.CampaignTeamPage })),
);
const SharedCampaignsPage = lazy(() => import('./pages/SharedCampaignsPage').then(module => ({ default: module.SharedCampaignsPage })));
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((module) => ({ default: module.NotificationsPage })),
);
const PasswordRecoveryPage = lazy(() =>
  import('./pages/PasswordRecoveryPage').then((module) => ({
    default: module.PasswordRecoveryPage,
  })),
);
const EmailVerificationPage = lazy(() =>
  import('./pages/EmailVerificationPage').then((module) => ({
    default: module.EmailVerificationPage,
  })),
);

const AdminProfilePage = lazy(() => import('./pages/admin/AdminProfilePage').then(module => ({ default: module.AdminProfilePage })));
const AdminAccountSettingsPage = lazy(() => import('./pages/admin/AdminAccountSettingsPage').then(module => ({ default: module.AdminAccountSettingsPage })));
const AdminNotificationsPage = lazy(() => import('./pages/admin/AdminNotificationsPage').then(module => ({ default: module.AdminNotificationsPage })));
const AdminChatPage = lazy(() => import('./pages/admin/AdminChatPage').then(module => ({ default: module.AdminChatPage })));

// Guard simple: si no hay token, redirige a login con la ruta previa en el estado
function PrivateRoute({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem('accessToken');
  const location = useLocation();
  return token ? (
    <>{children}</>
  ) : (
    <Navigate to="/login" replace state={{ from: location.pathname }} />
  );
}

function AppRoutes() {
  const location = useLocation();
  if (initialPasswordChangeRequired() && location.pathname !== INITIAL_PASSWORD_PATH) {
    return <Navigate to={INITIAL_PASSWORD_PATH} replace />;
  }
  const destination = location.pathname === INITIAL_PASSWORD_PATH ? null : administrativeDestination(location.pathname);
  if (destination) return <Navigate to={destination} replace />;
  const storedRole = localStorage.getItem('userRole');
  if (!administrativeRole() && localStorage.getItem('accessToken') && ['investor', 'entrepreneur'].includes(storedRole || '')
    && (location.pathname === '/admin' || location.pathname.startsWith('/admin/') || location.pathname === '/superadmin')) {
    return <Navigate to={storedRole === 'entrepreneur' ? '/entrepreneur-profile' : '/dashboard'} replace />;
  }
  return (
    <AsyncContent key={location.pathname}>
      <Routes>
        <Route path="/admin/profile" element={<PrivateRoute><AdminProfilePage /></PrivateRoute>} />
        <Route path="/admin/account-settings" element={<PrivateRoute><AdminAccountSettingsPage /></PrivateRoute>} />
        <Route path="/admin/notifications" element={<PrivateRoute><AdminNotificationsPage /></PrivateRoute>} />
        <Route path="/admin/chat/:conversationId?" element={<PrivateRoute><AdminChatPage /></PrivateRoute>} />
        <Route path="/login" element={<LoginPage />} />
        <Route path={INITIAL_PASSWORD_PATH} element={<PrivateRoute><InitialPasswordPage /></PrivateRoute>} />
        <Route path="/forgot-password" element={<PasswordRecoveryPage />} />
        <Route path="/reset-password" element={<PasswordRecoveryPage reset />} />
        <Route path="/verify-email" element={<EmailVerificationPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/auth/callback" element={<OAuthCallbackPage />} />
        <Route path="/explore" element={<ExploreCampaignsPage />} />
        <Route path="/saved-campaigns" element={<PrivateRoute><SavedCampaignsPage /></PrivateRoute>} />
        <Route path="/campaign-invitations" element={<PrivateRoute><CampaignInvitationsPage /></PrivateRoute>} />
        <Route path="/campaign-team/:campaignId" element={<PrivateRoute><CampaignTeamPage /></PrivateRoute>} />
        <Route path="/shared-campaigns" element={<PrivateRoute><SharedCampaignsPage /></PrivateRoute>} />
        <Route path="/donatok" element={<PitchFeedPage />} />
        <Route path="/campaign/:id" element={<CampaignDetailPage />} />
        <Route
          path="/chat"
          element={
            <PrivateRoute>
              <ChatPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/chat/:conversationId"
          element={
            <PrivateRoute>
              <ChatPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <PrivateRoute>
              <InvestorDashboardPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <PrivateRoute>
              <InvestorProfilePage />
            </PrivateRoute>
          }
        />
        <Route
          path="/entrepreneur-profile"
          element={
            <PrivateRoute>
              <EntrepreneurProfilePage />
            </PrivateRoute>
          }
        />
        <Route
          path="/entrepreneur-campaigns"
          element={
            <PrivateRoute>
              <MyCampaignsPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <PrivateRoute>
              <AdminDashboardPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <PrivateRoute>
              <AdminUsersPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/campaigns"
          element={
            <PrivateRoute>
              <AdminCampaignsPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/kyc"
          element={
            <PrivateRoute>
              <AdminKycPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/campaigns/review"
          element={
            <PrivateRoute>
              <CampaignReviewPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/expenses"
          element={
            <PrivateRoute>
              <AdminExpensesAuditPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/superadmin"
          element={
            <PrivateRoute>
              <SuperAdminDashboardPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/account-settings"
          element={
            <PrivateRoute>
              <AccountSettingsPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/notifications"
          element={
            <PrivateRoute>
              <NotificationsPage />
            </PrivateRoute>
          }
        />
        <Route path="/" element={<LandingPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AsyncContent>
  );
}

function App() {
  return (
    <BrowserRouter>
      <NotificationActionNotice />
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
