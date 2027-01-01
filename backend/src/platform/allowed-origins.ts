/**
 * Websites allowed to call the API from a browser. Anchored on both sides:
 * "https://evil-linventaire.app" must not match.
 */
export const ALLOWED_ORIGINS =
  /^https?:\/\/(localhost(:\d+)?|([a-z0-9-]+\.)*linventaire\.app)$/i;
