import { create } from "zustand";

const STORAGE_KEY = "sapielab-editor-auth";

interface StoredAuth {
  accessToken: string;
  apiBaseUrl: string;
  appOrigin: string;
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
      parsed.apiBaseUrl
    ) {
      return {
        accessToken: parsed.accessToken,
        apiBaseUrl: parsed.apiBaseUrl.replace(/\/+$/, ""),
        appOrigin: typeof parsed.appOrigin === "string" ? parsed.appOrigin.replace(/\/+$/, "") : "",
      };
    }
  } catch {
    // ignore corrupted session storage
  }
  return null;
}

export interface SapieLabAuthState {
  accessToken: string | null;
  apiBaseUrl: string;
  appOrigin: string;
  creditBalance: number | null;
  planLabel: string | null;
  canUseAiGeneration: boolean;
  isLoadingBilling: boolean;
  setAuth: (auth: StoredAuth) => void;
  clearAuth: () => void;
  refreshBilling: () => Promise<void>;
}

const initial = loadStoredAuth();

export const useSapieLabAuthStore = create<SapieLabAuthState>((set, get) => ({
  accessToken: initial?.accessToken ?? null,
  apiBaseUrl:
    initial?.apiBaseUrl ??
    ((import.meta.env.VITE_SAPIELAB_API_URL as string | undefined) || "http://localhost:5000/api/v1").replace(
      /\/+$/,
      "",
    ),
  appOrigin:
    initial?.appOrigin ??
    ((import.meta.env.VITE_SAPIELAB_APP_URL as string | undefined) || "http://127.0.0.1:3000").replace(
      /\/+$/,
      "",
    ),
  creditBalance: null,
  planLabel: null,
  canUseAiGeneration: true,
  isLoadingBilling: false,

  setAuth: (auth) => {
    const clean: StoredAuth = {
      accessToken: auth.accessToken,
      apiBaseUrl: auth.apiBaseUrl.replace(/\/+$/, ""),
      appOrigin: auth.appOrigin.replace(/\/+$/, ""),
    };
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage errors
    }
    set({
      accessToken: clean.accessToken,
      apiBaseUrl: clean.apiBaseUrl,
      appOrigin: clean.appOrigin,
    });
    void get().refreshBilling();
  },

  clearAuth: () => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    set({
      accessToken: null,
      creditBalance: null,
      planLabel: null,
      canUseAiGeneration: false,
    });
  },

  refreshBilling: async () => {
    const { accessToken, apiBaseUrl } = get();
    if (!accessToken) return;
    set({ isLoadingBilling: true });
    try {
      const res = await fetch(`${apiBaseUrl}/users/billing`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      });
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
    } catch {
      // keep previous balance on transient network error
    } finally {
      set({ isLoadingBilling: false });
    }
  },
}));
