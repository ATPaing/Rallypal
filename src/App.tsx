import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "./auth/RequireAuth";
import { ClubMapPage } from "./pages/app/ClubMapPage";
import { FriendsPage } from "./pages/app/FriendsPage";
import { GameActivityPage } from "./pages/app/GameActivityPage";
import { GameDetailPage } from "./pages/app/GameDetailPage";
import { GamesPage } from "./pages/app/GamesPage";
import { InvitationsPage } from "./pages/app/InvitationsPage";
import { MessagesPage } from "./pages/app/MessagesPage";
import { NotificationsPage } from "./pages/app/NotificationsPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SignInPage } from "./pages/SignInPage";
import { SignUpPage } from "./pages/SignUpPage";
import { VerifyPage } from "./pages/VerifyPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<SignUpPage />} />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify" element={<VerifyPage />} />
        <Route path="/app" element={<RequireAuth />}>
          <Route index element={<ClubMapPage />} />
          <Route path="games" element={<GamesPage />} />
          <Route path="games/new" element={<Navigate to="/app/games" replace />} />
          <Route path="games/:gameId" element={<GameDetailPage />} />
          <Route path="games/:gameId/activity" element={<GameActivityPage />} />
          <Route path="friends" element={<FriendsPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="messages/with/:userId" element={<MessagesPage />} />
          <Route path="invitations" element={<InvitationsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>
        <Route path="/signed-in" element={<Navigate to="/app" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
