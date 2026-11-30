"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AuthResponse, MeView } from "@campuspass/shared";
import { api, refreshSession, setAccessToken, subscribeSession } from "./api";

type Status = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  status: Status;
  user: MeView | null;
  isStudent: boolean;
  isCollegeAdmin: boolean;
  /** College this admin manages. */
  adminCollegeId: string | null;
  /** Call with the response of login/signup. */
  signIn: (auth: AuthResponse) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<MeView | null>(null);
  const queryClient = useQueryClient();

  const apply = useCallback((auth: AuthResponse | null) => {
    setAccessToken(auth?.accessToken ?? null);
    setUser(auth?.user ?? null);
    setStatus(auth ? "authenticated" : "anonymous");
  }, []);

  // On page load, try to restore the session from the httpOnly refresh cookie.
  useEffect(() => {
    subscribeSession(apply);
    void refreshSession().then(apply);
  }, [apply]);

  const signIn = useCallback(
    (auth: AuthResponse) => {
      apply(auth);
      // what you can see (e.g. college-only events) depends on who you are → refetch everything
      void queryClient.invalidateQueries();
    },
    [apply, queryClient],
  );

  const signOut = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    apply(null);
    queryClient.clear();
  }, [apply, queryClient]);

  const value = useMemo<AuthContextValue>(() => {
    const adminRole = user?.roles.find((r) => r.role === "COLLEGE_ADMIN");
    return {
      status,
      user,
      isStudent: !!user?.roles.some((r) => r.role === "STUDENT"),
      isCollegeAdmin: !!adminRole,
      adminCollegeId: adminRole?.collegeId ?? null,
      signIn,
      signOut,
    };
  }, [status, user, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
