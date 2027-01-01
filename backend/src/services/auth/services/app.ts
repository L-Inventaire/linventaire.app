import config from "config";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import totp from "totp-generator";
import Services from "../../../services";
import { AuthValidationJwtPayload } from "../types";
import { ValidResponse, BadRequestError, Context } from "../../../types";

// Must match the enrolment (frontend generates an otpauth URL with digits=6,
// algorithm=SHA512, period=30). The number of digits is NOT taken from the
// client input: letting `digits = body.code.length` would allow a 1-digit code
// (10 possibilities) to be brute-forced as a second factor.
const TOTP_DIGITS = 6;

const constantTimeEquals = (a: string, b: string) => {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

export const verifyAppValidationCode = async (
  ctx: Context,
  body: { code: string; token: string }
): Promise<ValidResponse> => {
  if (!ctx.id && !body.token) {
    throw BadRequestError("Invalid request");
  }

  const user = await Services.Users.getUser(ctx, {
    id: ctx.id,
    email: body.token,
  });

  const challenge = (user?.mfas?.list || []).find(
    (mfa) => mfa.type === "app"
  ).value;

  if (!user || !challenge) {
    throw BadRequestError("Invalid request");
  }

  const code = (body.code || "").trim();
  if (!/^\d{6}$/.test(code)) {
    throw BadRequestError("Invalid code");
  }

  const expected = totp(challenge, {
    period: 30,
    algorithm: "SHA-512",
    digits: TOTP_DIGITS,
    timestamp: new Date().getTime(),
  });

  if (!constantTimeEquals(code, expected)) {
    throw BadRequestError("Invalid code");
  }

  return {
    success: true,
    type: "app",
    validation_token: jwt.sign(
      { type: "app", user_id: user.id } as AuthValidationJwtPayload,
      config.get<string>("jwt.secret"),
      { expiresIn: 60 * 30 }
    ),
  };
};
