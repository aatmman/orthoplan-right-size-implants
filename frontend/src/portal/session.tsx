import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type Role = "surgeon" | "hospital_ops" | "distributor_ops" | "manufacturer_ops";
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  title: string;
  org_id: string;
  org_name: string;
  org_type: "hospital" | "distributor" | "manufacturer";
  last_login_at?: string | null;
}

const TOKEN_KEY = "rsk_session_token";
const API = "/api/v1";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T = any>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(`${API}${path}`, {
      method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Cannot reach the RightSize server. Check that the backend is running.");
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new ApiError(resp.status, data.error || `Request failed (${resp.status})`);
  return data as T;
}

interface SessionValue {
  user: SessionUser | null;
  token: string | null;
  ready: boolean;
  signIn: (email: string, password: string) => Promise<SessionUser>;
  register: (payload: Record<string, string>) => Promise<SessionUser>;
  signOut: () => void;
  api: <T = any>(path: string, body?: unknown, method?: string) => Promise<T>;
  setUser: (u: SessionUser) => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  const store = (t: string | null) => {
    setToken(t);
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable */
    }
  };

  useEffect(() => {
    let alive = true;
    if (!token) {
      setReady(true);
      return;
    }
    apiRequest<{ user: SessionUser }>("/auth/me", { token })
      .then((d) => alive && setUser(d.user))
      .catch(() => alive && store(null))
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const d = await apiRequest<{ token: string; user: SessionUser }>("/auth/login", { body: { email, password } });
    store(d.token);
    setUser(d.user);
    return d.user;
  }, []);

  const register = useCallback(async (payload: Record<string, string>) => {
    const d = await apiRequest<{ token: string; user: SessionUser }>("/auth/register", { body: payload });
    store(d.token);
    setUser(d.user);
    return d.user;
  }, []);

  const signOut = useCallback(() => {
    store(null);
    setUser(null);
    window.location.hash = "#/login";
  }, []);

  const api = useCallback(
    async <T,>(path: string, body?: unknown, method?: string) => {
      try {
        return await apiRequest<T>(path, { body, method, token });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          store(null);
          setUser(null);
        }
        throw e;
      }
    },
    [token]
  );

  const value = useMemo(() => ({ user, token, ready, signIn, register, signOut, api, setUser }), [user, token, ready, signIn, register, signOut, api]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}

/** Load data from the API with loading/error state; `reload()` re-fetches. */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const { api } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    api<T>(path)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

type Org = { id: string; name: string; city: string; region?: string };
/** Distributors for a kit request, with the one serving the user's own region first (the usual supplier). */
export function useDistributors() {
  const { user } = useSession();
  const { data: d } = useApi<{ organizations: Org[] }>("/organizations?type=distributor");
  const { data: h } = useApi<{ organizations: Org[] }>(user?.org_type === "hospital" ? "/organizations?type=hospital" : null);
  return useMemo(() => {
    if (!d) return null;
    const region = h?.organizations.find((o) => o.id === user?.org_id)?.region;
    const list = [...d.organizations].sort((a, b) => Number(b.region === region) - Number(a.region === region));
    return { organizations: list };
  }, [d, h, user?.org_id]);
}

export const ROLE_LABEL: Record<Role, string> = {
  surgeon: "Surgeon",
  hospital_ops: "OT / CSSD operations",
  distributor_ops: "Distributor operations",
  manufacturer_ops: "Manufacturer",
};
