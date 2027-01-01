import config from "config";
import { NextFunction, Request, Response } from "express";

const getFrameAncestors = () => {
  const domain = config.get<string>("server.domain").replace(/\/$/, "");
  return [
    "'self'",
    domain,
    "https://*.linventaire.app",
    // The frontend is served from another port in development
    ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:*"]),
  ].join(" ");
};

/**
 * The API only returns data and files: nothing it serves may run a script, even
 * an HTML or SVG file uploaded by a user and opened in the browser.
 */
export const getContentSecurityPolicy = (contentType: string) => {
  const ancestors = `frame-ancestors ${getFrameAncestors()}`;
  // The PDF viewers of the browsers don't work in a sandbox. Scripts of a PDF
  // never have access to the origin.
  if (/^application\/pdf\b/i.test(contentType)) return ancestors;
  return [
    "default-src 'none'",
    "img-src 'self' data:",
    "media-src 'self'",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    ancestors,
    "sandbox",
  ].join("; ");
};

export const securityHeaders = (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  // The urls contain ids giving access to documents (files, signing sessions)
  res.setHeader("Referrer-Policy", "no-referrer");
  if (config.get<string>("server.domain").startsWith("https://")) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
  }

  // Depends on the content type, known when the headers are sent
  const writeHead = res.writeHead;
  res.writeHead = function (this: Response, ...args: any[]) {
    const inline = args.find((a) => a && typeof a === "object") || {};
    const contentType =
      inline["Content-Type"] || res.getHeader("Content-Type") || "";
    res.setHeader(
      "Content-Security-Policy",
      getContentSecurityPolicy(String(contentType))
    );
    return (writeHead as any).apply(this, args);
  } as any;
  next();
};
