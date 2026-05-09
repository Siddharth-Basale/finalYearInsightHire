import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const navItems = [
  { path: "/dashboard", label: "Dashboard" },
];

export default function Header() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const onSignOut = async () => {
    await signOut();
    navigate("/");
  };

  return (
    <header className="header">
      <div className="container nav-wrap">
        <div className="brand">InsightAI</div>
        <nav className="nav">
          {navItems.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className={location.pathname === item.path ? "nav-link active" : "nav-link"}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="auth-actions">
          {user ? (
            <>
              <span className="muted">{user.name || user.email || user.candidateId}</span>
              <button onClick={onSignOut} className="btn ghost">
                End session
              </button>
            </>
          ) : (
            <span className="muted">Launch this page from module1</span>
          )}
        </div>
      </div>
    </header>
  );
}

