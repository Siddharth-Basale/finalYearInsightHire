import { Navigate, Route, Routes } from "react-router-dom";
import Header from "./components/Header";
import ProtectedRoute from "./components/ProtectedRoute";
import DashboardPage from "./pages/DashboardPage";
import HomePage from "./pages/HomePage";
import InterviewDetailsPage from "./pages/InterviewDetailsPage";
import InterviewFeedbackPage from "./pages/InterviewFeedbackPage";
import InterviewStartPage from "./pages/InterviewStartPage";
import LaunchPage from "./pages/LaunchPage";

function App() {
  return (
    <div className="app-shell">
      <Header />
      <main className="container">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/launch" element={<LaunchPage />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/interview/:id"
            element={
              <ProtectedRoute>
                <InterviewDetailsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/interview/:id/start"
            element={
              <ProtectedRoute>
                <InterviewStartPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/interview/:id/feedback"
            element={
              <ProtectedRoute>
                <InterviewFeedbackPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;
