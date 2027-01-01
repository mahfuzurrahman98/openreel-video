import { create } from "zustand";

const STORAGE_KEY = "sapielab-editor-auth";
const ENDPOINTS_STORAGE_KEY = "sapielab-editor-endpoints";

export interface SapieLabUser {
  id?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  name?: string;
}

interface StoredAuth {
  accessToken: string;
  apiBaseUrl: string;
  appOrigin: string;
  user?: SapieLabUser | null;
}

interface StoredEndpoints {
  apiBaseUrl: string;
  appOrigin: string;
}

function isAllowedHostUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:") {
      const host = parsed.hostname.toLowerCase();
      if (host === "sapielab.com" || host.endsWith(".sapielab.com")) {
        return true;
      }
      const configuredApi = (import.meta.env.VITE_SAPIELAB_API_URL as string | undefined)?.trim();
      const configuredApp = (import.meta.env.VITE_SAPIELAB_APP_URL as string | undefined)?.trim();
      for (const candidate of [configuredApi, configuredApp]) {
        if (!candidate) continue;
        try {
          if (parsed.origin === new URL(candidate).origin) {
            return true;
          }
        } catch {
          // ignore malformed env
        }
      }
      return false;
    }
    if (
      import.meta.env.DEV &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function loadStoredEndpoints(): Partial<StoredEndpoints> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ENDPOINTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<StoredEndpoints>;
    return {
      apiBaseUrl:
        typeof parsed.apiBaseUrl === "string" && isAllowedHostUrl(parsed.apiBaseUrl)
          ? parsed.apiBaseUrl.replace(/\/+$/, "")
          : undefined,
      appOrigin:
        typeof parsed.appOrigin === "string" && isAllowedHostUrl(parsed.appOrigin)
          ? parsed.appOrigin.replace(/\/+$/, "")
          : undefined,
    };
  } catch {
    return {};
  }
}

function saveStoredEndpoints(endpoints: StoredEndpoints): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ENDPOINTS_STORAGE_KEY, JSON.stringify(endpoints));
  } catch {
    // ignore storage errors
  }
}

function resolveDefaultEndpoints(): StoredEndpoints {
  const saved = loadStoredEndpoints();
  const envApi = (import.meta.env.VITE_SAPIELAB_API_URL as string | undefined)?.trim();
  const envApp = (import.meta.env.VITE_SAPIELAB_APP_URL as string | undefined)?.trim();

  const currentHost =
    typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
  const isProdSapieLabHost =
    currentHost === "sapielab.com" || currentHost.endsWith(".sapielab.com");
  const isLocalHost = currentHost === "localhost" || currentHost === "127.0.0.1";

  // Default to port 7000 for backend and 127.0.0.1:3000 (matching OAuth redirect host) in local dev
  const fallbackApi = isProdSapieLabHost
    ? "https://api.sapielab.com"
    : import.meta.env.DEV && isLocalHost
      ? `http://${currentHost}:7000`
      : "https://api.sapielab.com";

  const fallbackApp = isProdSapieLabHost
    ? "https://sapielab.com"
    : import.meta.env.DEV && isLocalHost
      ? "http://127.0.0.1:3000"
      : "https://sapielab.com";

  const apiBaseUrl = (
    (envApi && isAllowedHostUrl(envApi) ? envApi : undefined) ??
    saved.apiBaseUrl ??
    fallbackApi
  ).replace(/\/+$/, "");

  const appOrigin = (
    (envApp && isAllowedHostUrl(envApp) ? envApp : undefined) ??
    saved.appOrigin ??
    fallbackApp
  ).replace(/\/+$/, "");

  return { apiBaseUrl, appOrigin };
}

function loadStoredAuth(): StoredAuth | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (
      typeof parsed.accessToken === "string" &&
      parsed.accessToken &&
      typeof parsed.apiBaseUrl === "string" &&
      isAllowedHostUrl(parsed.apiBaseUrl)
    ) {
      const safeAppOrigin =
        typeof parsed.appOrigin === "string" && isAllowedHostUrl(parsed.appOrigin)
          ? parsed.appOrigin.replace(/\/+$/, "")
          : "";
      return {
        accessToken: parsed.accessToken,
        apiBaseUrl: parsed.apiBaseUrl.replace(/\/+$/, ""),
        appOrigin: safeAppOrigin,
        user: parsed.user && typeof parsed.user === "object" ? parsed.user : null,
      };
    }
  } catch {
    // ignore corrupted session storage
  }
  return null;
}

function buildRefreshCandidateUrls(primaryApiUrl: string): string[] {
  const seen = new Set<string>();
  const add = (url: string | undefined) => {
    if (!url) return;
    const clean = url.replace(/\/+$/, "");
    if (clean && isAllowedHostUrl(clean) && !seen.has(clean)) {
      seen.add(clean);
    }
  };

  add(primaryApiUrl);

  if (import.meta.env.DEV && typeof window !== "undefined") {
    const pageHost = window.location.hostname.toLowerCase();
    if (pageHost === "localhost" || pageHost === "127.0.0.1") {
      const altHost = pageHost === "localhost" ? "127.0.0.1" : "localhost";
      add(`http://${pageHost}:7000`);
      add(`http://${altHost}:7000`);
      add(`http://${pageHost}:8000`);
      add(`http://${altHost}:8000`);
    }
  }

  return Array.from(seen);
}

export interface SapieLabAuthState {
  accessToken: string | null;
  user: SapieLabUser | null;
  apiBaseUrl: string;
  appOrigin: string;
  creditBalance: number | null;
  planLabel: string | null;
  canUseAiGeneration: boolean;
  isLoadingBilling: boolean;
  isRestoringSession: boolean;
  setAuth: (auth: StoredAuth & { user?: SapieLabUser | null }) => void;
  setEndpoints: (endpoints: Partial<StoredEndpoints>) => void;
  clearAuth: () => void;
  openSignInPopup: () => void;
  refreshSession: (options?: { clearOnFail?: boolean }) => Promise<string | null>;
  refreshBilling: (options?: { allowRefresh?: boolean }) => Promise<void>;
}

const initial = loadStoredAuth();
const defaultEndpoints = resolveDefaultEndpoints();

let refreshInFlight: Promise<string | null> | null = null;

async function requestRefreshFromEndpoint(
  baseUrl: string,
): Promise<{ status: number; accessToken: string | null; user: SapieLabUser | null }> {
  try {
    const res = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: {
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      return { status: res.status, accessToken: null, user: null };
    }

    const json = (await res.json().catch(() => ({}))) as {
      data?: {
        accessToken?: string;
        user?: SapieLabUser;
      };
    };

    return {
      status: res.status,
      accessToken:
        typeof json.data?.accessToken === "string" && json.data.accessToken
          ? json.data.accessToken
          : null,
      user: json.data?.user ?? null,
    };
  } catch {
    return { status: 0, accessToken: null, user: null };
  }
}

export const useSapieLabAuthStore = create<SapieLabAuthState>((set, get) => ({
  accessToken: initial?.accessToken ?? null,
  user: initial?.user ?? null,
  apiBaseUrl: initial?.apiBaseUrl ?? defaultEndpoints.apiBaseUrl,
  appOrigin: initial?.appOrigin || defaultEndpoints.appOrigin,
  creditBalance: null,
  planLabel: null,
  canUseAiGeneration: true,
  isLoadingBilling: false,
  isRestoringSession: false,

  setAuth: (auth) => {
    const cleanApi = auth.apiBaseUrl.replace(/\/+$/, "");
    const cleanApp = (auth.appOrigin || get().appOrigin).replace(/\/+$/, "");
    const nextUser = auth.user !== undefined ? auth.user : get().user;
    const clean: StoredAuth = {
      accessToken: auth.accessToken,
      apiBaseUrl: cleanApi,
      appOrigin: cleanApp,
      ...(nextUser ? { user: nextUser } : {}),
    };
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage errors
    }
    if (isAllowedHostUrl(cleanApi) && isAllowedHostUrl(cleanApp)) {
      saveStoredEndpoints({ apiBaseUrl: cleanApi, appOrigin: cleanApp });
    }
    set({
      accessToken: clean.accessToken,
      user: nextUser,
      apiBaseUrl: clean.apiBaseUrl,
      appOrigin: clean.appOrigin,
      isRestoringSession: false,
    });
    void get().refreshBilling({ allowRefresh: true });
  },

  setEndpoints: (endpoints) => {
    const nextApi =
      endpoints.apiBaseUrl && isAllowedHostUrl(endpoints.apiBaseUrl)
        ? endpoints.apiBaseUrl.replace(/\/+$/, "")
        : get().apiBaseUrl;
    const nextApp =
      endpoints.appOrigin && isAllowedHostUrl(endpoints.appOrigin)
        ? endpoints.appOrigin.replace(/\/+$/, "")
        : get().appOrigin;
    saveStoredEndpoints({ apiBaseUrl: nextApi, appOrigin: nextApp });
    set({ apiBaseUrl: nextApi, appOrigin: nextApp });
  },

  clearAuth: () => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    set({
      accessToken: null,
      user: null,
      creditBalance: null,
      planLabel: null,
      canUseAiGeneration: false,
      isRestoringSession: false,
    });
  },

  openSignInPopup: () => {
    if (typeof window === "undefined") return;
    const cleanOrigin = (get().appOrigin || "https://sapielab.com").replace(/\/+$/, "");
    const params = new URLSearchParams({
      returnTo: window.location.origin,
      mode: "popup",
    });
    const url = `${cleanOrigin}/app/editor-connect?${params.toString()}`;
    const width = 480;
    const height = 620;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    window.open(
      url,
      "sapielab-auth-popup",
      `popup=yes,width=${width},height=${height},left=${left},top=${top}`,
    );
  },

  refreshSession: async (options) => {
    const clearOnFail = options?.clearOnFail === true;

    if (refreshInFlight) {
      return refreshInFlight;
    }

    const hadToken = Boolean(get().accessToken);
    if (!hadToken) {
      set({ isRestoringSession: true });
    }

    refreshInFlight = (async (): Promise<string | null> => {
      try {
        const candidates = buildRefreshCandidateUrls(get().apiBaseUrl);
        let sawAuthFailure = false;

        for (const candidateApi of candidates) {
          const result = await requestRefreshFromEndpoint(candidateApi);
          if (result.accessToken) {
            let cleanApp = get().appOrigin;
            if (import.meta.env.DEV) {
              try {
                const apiHost = new URL(candidateApi).hostname;
                if (apiHost === "127.0.0.1" || apiHost === "localhost") {
                  cleanApp = `http://${apiHost}:3000`;
                }
              } catch {
                // keep existing appOrigin
              }
            }
            const nextUser = result.user ?? get().user;
            const clean: StoredAuth = {
              accessToken: result.accessToken,
              apiBaseUrl: candidateApi,
              appOrigin: cleanApp,
              ...(nextUser ? { user: nextUser } : {}),
            };
            try {
              window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
            } catch {
              // ignore storage errors
            }
            if (isAllowedHostUrl(candidateApi) && isAllowedHostUrl(cleanApp)) {
              saveStoredEndpoints({ apiBaseUrl: candidateApi, appOrigin: cleanApp });
            }
            set({
              accessToken: result.accessToken,
              user: nextUser,
              apiBaseUrl: candidateApi,
              appOrigin: cleanApp,
              isRestoringSession: false,
            });
            void get().refreshBilling({ allowRefresh: false });
            return result.accessToken;
          }
          if (result.status === 400 || result.status === 401) {
            sawAuthFailure = true;
          }
        }

        if (sawAuthFailure && (clearOnFail || !hadToken)) {
          get().clearAuth();
        }
        return null;
      } finally {
        set({ isRestoringSession: false });
        refreshInFlight = null;
      }
    })();

    return refreshInFlight;
  },

  refreshBilling: async (options) => {
    const allowRefresh = options?.allowRefresh !== false;
    let { accessToken } = get();
    const { apiBaseUrl } = get();
    if (!accessToken) return;
    set({ isLoadingBilling: true });
    try {
      let res = await fetch(`${apiBaseUrl}/users/billing`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      });
      if (res.status === 401 && allowRefresh) {
        const renewed = await get().refreshSession({ clearOnFail: true });
        if (!renewed) {
          return;
        }
        accessToken = renewed;
        res = await fetch(`${get().apiBaseUrl}/users/billing`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
        });
      }
      if (res.status === 401) {
        get().clearAuth();
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        data?: {
          credit?: {
            currentCreditBalance?: number;
            activePlanLabel?: string | null;
            canUseAiGeneration?: boolean;
          };
        };
      };
      const credit = json.data?.credit;
      if (credit) {
        set({
          creditBalance:
            typeof credit.currentCreditBalance === "number"
              ? credit.currentCreditBalance
              : null,
          planLabel: credit.activePlanLabel ?? null,
          canUseAiGeneration: credit.canUseAiGeneration !== false,
        });
      }

      // Hydrate user profile whenever user details are not yet loaded
      const existingUser = get().user;
      if (
        accessToken &&
        (!existingUser || (!existingUser.firstName && !existingUser.name && !existingUser.email))
      ) {
        const profileRes = await fetch(`${get().apiBaseUrl}/users/profile`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
        }).catch(() => null);
        if (profileRes?.ok) {
          const profileJson = (await profileRes.json().catch(() => ({}))) as {
            data?: { user?: SapieLabUser };
          };
          const fetchedUser = profileJson.data?.user;
          if (fetchedUser) {
            set({ user: fetchedUser });
            try {
              const currentToken = get().accessToken;
              if (currentToken) {
                window.sessionStorage.setItem(
                  STORAGE_KEY,
                  JSON.stringify({
                    accessToken: currentToken,
                    apiBaseUrl: get().apiBaseUrl,
                    appOrigin: get().appOrigin,
                    user: fetchedUser,
                  }),
                );
              }
            } catch {
              // ignore storage errors
            }
          }
        }
      }
    } catch {
      // keep previous balance on transient network error
    } finally {
      set({ isLoadingBilling: false });
    }
  },
}));
