import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";

export default function LaunchPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setLaunchToken } = useAuth();
  const token = searchParams.get("token");

  useEffect(() => {
    if (!token) {
      toast.error("Missing launch token");
      navigate("/", { replace: true });
      return;
    }

    try {
      setLaunchToken(token);
      navigate("/dashboard", { replace: true });
    } catch (error) {
      toast.error(error.message || "Invalid launch token");
      navigate("/", { replace: true });
    }
  }, [navigate, setLaunchToken, token]);

  return <div className="card">Starting your mock interview session...</div>;
}
