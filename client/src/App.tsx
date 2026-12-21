import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthPage } from './pages/AuthPage';
import { DEFAULT_MATCH_ID, MatchCentre } from './pages/MatchCentre';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to={`/match/${DEFAULT_MATCH_ID}`} replace />} />
      <Route path="/match/:matchId" element={<MatchCentre />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
