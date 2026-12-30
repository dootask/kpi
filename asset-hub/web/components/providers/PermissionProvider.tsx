"use client";

import { createContext, useContext, useEffect, useState, useMemo } from "react";
import {
  AUTH_EVENT,
  getStoredAuth,
  type StoredAuth,
} from "@/lib/utils/auth-storage";
import { getApiClient } from "@/lib/http/client";
import { hosted } from "@/lib/dootask";

type SessionUser = {
  id: number | string;
  nickname?: string;
  email?: string;
  isSystemAdmin?: boolean;
};

type PermissionContextType = {
  user: SessionUser | null;
  userReady: boolean;
  isAdmin: boolean;
  isApprover: boolean;
  adminUserIds: number[];
  approverUserIds: number[];
};

const PermissionContext = createContext<PermissionContextType | null>(null);

type MeResponse = {
  data: {
    id: number;
    nickname?: string;
    email?: string;
    isAdmin?: boolean;
    isApprover?: boolean;
    isSystemAdmin?: boolean;
  };
};

type Props = {
  children: React.ReactNode;
};

export function PermissionProvider({ children }: Props) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [userReady, setUserReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isApprover, setIsApprover] = useState(false);
  const [authTick, setAuthTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const readStoredUser = () => {
      const stored = getStoredAuth();
      if (!stored) {
        setUser(null);
        return;
      }
      setUser({
        id: stored.userId,
        nickname: stored.nickname,
        email: stored.email,
        isSystemAdmin: stored.isSystemAdmin,
      });
    };

    readStoredUser();

    const handleUserUpdated = (event: Event) => {
      const detail = (event as CustomEvent<StoredAuth | null>).detail;
      if (detail && detail.userId) {
        setUser({
          id: detail.userId,
          nickname: detail.nickname,
          email: detail.email,
          isSystemAdmin: detail.isSystemAdmin,
        });
      } else {
        setUser(null);
      }
      setAuthTick((t) => t + 1);
    };

    window.addEventListener(AUTH_EVENT, handleUserUpdated);
    return () => {
      window.removeEventListener(AUTH_EVENT, handleUserUpdated);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function resolveFromBackend() {
      const inHost = await hosted();
      if (cancelled) return;
      if (!inHost) {
        setUserReady(true);
        return;
      }
      try {
        const client = await getApiClient();
        const resp = await client.get<MeResponse>("/apps/asset-hub/api/me", {
          headers: { "Cache-Control": "no-cache" },
        });
        if (cancelled) return;
        const data = resp.data?.data;
        if (data && data.id) {
          setUser({
            id: String(data.id),
            nickname: data.nickname,
            email: data.email,
            isSystemAdmin: data.isSystemAdmin,
          });
          setIsAdmin(Boolean(data.isAdmin));
          setIsApprover(Boolean(data.isApprover));
          setUserReady(true);
        }
      } catch {
        // Wait for DooTaskBridge or fallback timer
      }
    }
    void resolveFromBackend();
    return () => {
      cancelled = true;
    };
  }, [authTick]);

  // Fallback so UI never hangs indefinitely
  useEffect(() => {
    if (typeof window === "undefined" || userReady) return;
    const timer = window.setTimeout(() => setUserReady(true), 3000);
    return () => window.clearTimeout(timer);
  }, [userReady]);

  const value = useMemo<PermissionContextType>(
    () => ({
      user,
      userReady,
      isAdmin,
      isApprover,
      adminUserIds: [],
      approverUserIds: [],
    }),
    [user, userReady, isAdmin, isApprover],
  );

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  );
}

export function usePermissions() {
  const context = useContext(PermissionContext);
  if (!context) {
    throw new Error("usePermissions must be used within a PermissionProvider");
  }
  return context;
}
