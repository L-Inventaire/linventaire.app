/**
 * Content Security Policy of the static websites (frontend, api-docs, user-docs).
 * Injected as a <meta> at build time, so it applies whatever serves the files
 * (nginx, CloudFront). "frame-ancestors" only works as a header: see
 * frontend/security-headers.conf and docs/SECURITY_HEADERS.md.
 *
 * Nothing is allowed by default: a new external service must be added in the
 * vite.config.ts of the website using it.
 */
export const cspPlugin = (sources: { [directive: string]: string[] } = {}) => {
  const policy: { [directive: string]: string[] } = {
    "default-src": ["'none'"],
    "script-src": ["'self'"],
    // Styles are injected at runtime by the UI libraries
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'"],
    "manifest-src": ["'self'"],
    "form-action": ["'self'"],
    "base-uri": ["'none'"],
    "object-src": ["'none'"],
  };
  for (const [directive, values] of Object.entries(sources)) {
    policy[directive] = [...(policy[directive] || []), ...values];
  }
  const content = Object.entries(policy)
    .map(([directive, values]) => `${directive} ${values.join(" ")}`)
    .join("; ");

  return {
    name: "csp",
    // The development server needs inline scripts
    apply: "build" as const,
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content },
        injectTo: "head-prepend" as const,
      },
      {
        tag: "meta",
        attrs: { name: "referrer", content: "strict-origin" },
        injectTo: "head-prepend" as const,
      },
    ],
  };
};
