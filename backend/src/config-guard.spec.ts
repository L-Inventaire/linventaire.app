import { afterEach, describe, expect, jest, test } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

const devJwtSecret: string = JSON.parse(
  readFileSync(join(__dirname, "../config/default.json"), "utf8")
).jwt.secret;

const mockValues: Record<string, string> = {};
jest.mock("config", () => ({
  __esModule: true,
  default: {
    has: (path: string) => path in mockValues,
    get: (path: string) => mockValues[path],
  },
}));

import { assertSecureConfig } from "./config-guard";

const env = process.env.NODE_ENV;

const startWithJwtSecret = (secret: string, nodeEnv = "production") => {
  process.env.NODE_ENV = nodeEnv;
  Object.assign(mockValues, {
    "jwt.secret": secret,
    "signatures.secret": "a-strong-secret",
    "db.encryption_key": "a-strong-key",
    "signature.adapter": "internal",
  });
  assertSecureConfig();
};

describe("assertSecureConfig", () => {
  afterEach(() => {
    process.env.NODE_ENV = env;
  });

  test("starts in production with its own JWT secret", () => {
    expect(() => startWithJwtSecret("a-strong-jwt-secret")).not.toThrow();
  });

  test("refuses to start in production without JWT secret", () => {
    expect(() => startWithJwtSecret("")).toThrow(/JWT_SECRET/);
  });

  test("refuses to start in production with the development JWT secret", () => {
    expect(() => startWithJwtSecret(devJwtSecret)).toThrow(/JWT_SECRET/);
  });

  test("accepts the development JWT secret in development", () => {
    expect(() =>
      startWithJwtSecret(devJwtSecret, "development")
    ).not.toThrow();
  });
});
