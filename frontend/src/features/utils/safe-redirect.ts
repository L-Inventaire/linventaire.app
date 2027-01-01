/**
 * Path to open after the login, from the "redirect" url parameter. Only inside
 * the application: "javascript:..." or another website would be an open door.
 */
export const getSafeRedirect = (redirect: string | null): string | null => {
  if (!redirect) return null;
  try {
    const url = new URL(redirect, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
};
