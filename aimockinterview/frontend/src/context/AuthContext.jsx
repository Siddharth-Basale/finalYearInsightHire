/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useMemo, useState } from "react";

const AuthContext = createContext(null);
const TOKEN_KEY = "module1_mock_launch_token";

function parseJwt(token) {
  try {
    const [, payload] = token.split(".");
    const raw = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [user, setUser] = useState(() => {
    const existing = localStorage.getItem(TOKEN_KEY) || "";
    const claims = existing ? parseJwt(existing) : null;
    if (!claims) return null;
    return {
      candidateId: claims.candidateId,
      module1UserId: claims.module1UserId,
      email: claims.email || "",
      name: claims.name || "",
      role: claims.role || "candidate",
    };
  });

  const loading = false;

  const setLaunchToken = useCallback((nextToken) => {
    if (!nextToken || nextToken === token) {
      return;
    }

    const claims = parseJwt(nextToken);
    if (!claims?.candidateId || !claims?.module1UserId) {
      throw new Error("Invalid launch token payload");
    }
    localStorage.setItem(TOKEN_KEY, nextToken);
    setToken(nextToken);
    setUser({
      candidateId: String(claims.candidateId),
      module1UserId: String(claims.module1UserId),
      email: claims.email || "",
      name: claims.name || "",
      role: claims.role || "candidate",
    });
  }, [token]);

  const signOut = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken("");
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, token, loading, setLaunchToken, signOut }),
    [user, token, loading, setLaunchToken, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

