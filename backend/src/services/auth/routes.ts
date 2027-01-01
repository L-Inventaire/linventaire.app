import { Router } from "express";
import { checkRole, checkRoleAny, denyApiKeys } from "../common";
import { verifyAppValidationCode } from "./services/app";
import {
  requestEmailValidation,
  verifyEmailValidationCode,
} from "./services/email";
import { extendOrUpdateToken, getMethods } from "./services/mfas";
import { verifyPassword } from "./services/password";
import { requestSmsValidation, verifySmsValidationCode } from "./services/sms";
import { Ctx } from "../utils";
import { BadRequestError } from "../../types";
import { createRateLimiter, RateLimiterAbstract } from "../rate-limiter";

// Brute-force protection for credential/OTP verification: much stricter than the
// global gateway limiter. Two buckets so neither a single account nor a single
// source can be hammered, without blocking legitimate users who share an IP
// (office / NAT): a tight per-identity bucket (the real anti-brute-force guard)
// and a looser per-IP bucket (anti-spray). Codes are short-lived (OTP) or TOTP,
// so these budgets are ample for a legitimate user.
let mfaIdentityLimiter: RateLimiterAbstract | null = null;
let mfaIpLimiter: RateLimiterAbstract | null = null;
const consumeMfaRateLimit = async (req: any) => {
  if (!mfaIdentityLimiter) {
    mfaIdentityLimiter = await createRateLimiter("mfa-validate-id", {
      points: 10,
      duration: 300,
    });
  }
  if (!mfaIpLimiter) {
    mfaIpLimiter = await createRateLimiter("mfa-validate-ip", {
      points: 50,
      duration: 300,
    });
  }
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  const method = req.params?.method_id || req.body?.type || "auth";
  const identity = (
    req.body?.email ||
    req.body?.phone ||
    req.body?.token ||
    ""
  )
    .toString()
    .toLowerCase();
  const consumers = [mfaIpLimiter.consume(`ip:${ip}`)];
  if (identity) {
    consumers.push(mfaIdentityLimiter.consume(`id:${method}:${identity}`));
  }
  try {
    await Promise.all(consumers);
  } catch (e) {
    throw BadRequestError("Too many attempts, please try again later");
  }
};

export default (router: Router) => {
  // Api keys can't be used to get a session token or to manage authentication factors
  router.use(denyApiKeys());

  router.get("/status", (req, res) => {
    try {
      //Fixme: check if the service is up
    } catch (e: any) {
      res.json({ error: e.message });
      return;
    }
    res.json("ok");
  });

  router.post("/login", checkRole("NOTHING"), async (req, res) => {
    const ctx = Ctx.get(req)!.context;

    if (req.body.type === "email") {
      res.json(
        await extendOrUpdateToken(ctx, {
          auth_validation_token: req.body.value,
        })
      );
    }
    if (req.body.type === "phone") {
      res.json(
        await extendOrUpdateToken(ctx, {
          auth_validation_token: req.body.value,
        })
      );
    }
    if (req.body.type === "password") {
      await consumeMfaRateLimit(req);
      const result = await verifyPassword(ctx, {
        email: req.body.email,
        phone: req.body.phone,
        code: req.body.value,
      });
      res.json(
        await extendOrUpdateToken(ctx, {
          auth_validation_token: result.validation_token,
        })
      );
    }
  });

  router.post("/token", checkRoleAny(["NOTHING", "USER"]), async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    res.json(await extendOrUpdateToken(ctx, req.body));
  });

  router.get("/logout", checkRole("USER"), (req, res) => {
    res.json({ success: true });
  });

  router.post(
    "/mfa/methods",
    checkRoleAny(["NOTHING", "USER"]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await getMethods(ctx, req.body));
    }
  );

  router.post(
    "/mfa/methods/:method_id/request",
    checkRoleAny(["NOTHING", "USER"]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      if (req.params.method_id === "email") {
        res.json(await requestEmailValidation(ctx, req.body));
      } else if (req.params.method_id === "phone") {
        res.json(await requestSmsValidation(ctx, req.body));
      } else {
        throw BadRequestError("Invalid MFA method");
      }
    }
  );

  router.post(
    "/mfa/methods/:method_id/validate",
    checkRoleAny(["NOTHING", "USER"]),
    async (req, res) => {
      try {
        const ctx = Ctx.get(req)!.context;
        await consumeMfaRateLimit(req);
        if (req.params.method_id === "email") {
          res.json(await verifyEmailValidationCode(ctx, req.body));
        } else if (req.params.method_id === "phone") {
          res.json(await verifySmsValidationCode(ctx, req.body));
        } else if (req.params.method_id === "password") {
          res.json(await verifyPassword(ctx, req.body));
        } else if (req.params.method_id === "app") {
          res.json(await verifyAppValidationCode(ctx, req.body));
        } else {
          throw BadRequestError("Invalid MFA method");
        }
      } catch (e: any) {
        console.log(e);
        throw e;
      }
    }
  );
};
