export function loadSapieLabPrefs<T extends Record<string, unknown>>(
  key: string,
): Partial<T> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Partial<T>;
    }
  } catch {
    // Ignore corrupted storage or private-browsing errors
  }
  return {};
}

export function saveSapieLabPrefs<T extends Record<string, unknown>>(
  key: string,
  prefs: T,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}
