import { createContext, useContext, useState, useCallback } from "react";
import api from "../api/axios";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => {
    const token = localStorage.getItem("novva_token");
    const role = localStorage.getItem("novva_role");
    const name = localStorage.getItem("novva_name");
    const mustChangePassword = localStorage.getItem("novva_must_change_password") === "true";
    return token ? { token, role, name, mustChangePassword } : null;
  });

  const login = useCallback(async (email, password) => {
    const res = await api.post("/auth/login", { email, password });
    const { token, role, name } = res.data.data;
    // Admin-provisioned accounts must set their own password before any
    // dashboard is reachable (see ProtectedRoute + pages/SetPassword.jsx).
    const mustChangePassword = Boolean(res.data.data.mustChangePassword);

    localStorage.setItem("novva_token", token);
    localStorage.setItem("novva_role", role);
    localStorage.setItem("novva_name", name);
    localStorage.setItem("novva_must_change_password", String(mustChangePassword));
    setAuth({ token, role, name, mustChangePassword });

    return { role, mustChangePassword };
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("novva_token");
    localStorage.removeItem("novva_role");
    localStorage.removeItem("novva_name");
    localStorage.removeItem("novva_must_change_password");
    setAuth(null);
  }, []);

  const clearMustChangePassword = useCallback(() => {
    localStorage.removeItem("novva_must_change_password");
    setAuth((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
  }, []);

  const updateName = useCallback((name) => {
    localStorage.setItem("novva_name", name);
    setAuth((prev) => (prev ? { ...prev, name } : prev));
  }, []);

  return (
    <AuthContext.Provider value={{ auth, login, logout, updateName, clearMustChangePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
