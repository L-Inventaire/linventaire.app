import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import express from "express";
import http from "http";
import { AddressInfo } from "net";
import { ALLOWED_ORIGINS } from "../platform/allowed-origins";
import { securityHeaders } from "./security-headers";

describe("allowed origins", () => {
  test.each([
    "https://app.linventaire.app",
    "https://linventaire.app",
    "http://localhost:3006",
  ])("%s is allowed", (origin) => {
    expect(ALLOWED_ORIGINS.test(origin)).toBe(true);
  });

  test.each([
    "https://evil-linventaire.app",
    "https://evillinventaire.app",
    "https://linventaire.app.evil.com",
    "https://evil.com/?localhost:3000",
    "https://evil.com#.linventaire.app",
  ])("%s is refused", (origin) => {
    expect(ALLOWED_ORIGINS.test(origin)).toBe(false);
  });
});

describe("security headers", () => {
  let server: http.Server;
  let url = "";

  beforeAll(async () => {
    const app = express();
    app.use(securityHeaders);
    app.get("/json", (_req, res) => void res.json({}));
    app.get("/html", (_req, res) => void res.type("html").send("<script>"));
    app.get("/pdf", (_req, res) => void res.type("pdf").send("%PDF"));
    app.get("/raw", (_req, res) => {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end("png");
    });
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => void server.close());

  test.each(["/json", "/html", "/raw"])("%s can't run scripts", async (path) => {
    const { headers } = await fetch(url + path);
    const csp = headers.get("content-security-policy");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("sandbox");
    expect(csp).toContain("frame-ancestors");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("no-referrer");
  });

  test("a PDF can be displayed by the application only", async () => {
    const { headers } = await fetch(url + "/pdf");
    const csp = headers.get("content-security-policy");
    expect(csp).toMatch(/^frame-ancestors 'self'/);
    expect(csp).not.toContain("sandbox");
  });
});
