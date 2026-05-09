import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function HomePage() {
  const { user } = useAuth();

  return (
    <section className="card">
      <h1>AI Mock Interview Platform</h1>
      <p className="muted">
        Start this module from the candidate dashboard in module1 to continue with your linked profile.
      </p>
      <div className="row">
        {user ? (
          <Link to="/dashboard" className="btn primary">
            Go to Dashboard
          </Link>
        ) : (
          <span className="muted">Waiting for launch token...</span>
        )}
      </div>
    </section>
  );
}

