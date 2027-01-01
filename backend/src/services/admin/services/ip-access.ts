import config from "config";
import jwt from "jsonwebtoken";
import platform from "../../../platform";
import Services from "../../../services";
import {
  BadRequestError,
  Context,
  ForbiddenError,
  UnauthorizedError,
} from "../../../types";
import Users, {
  AdminSecurity,
  UsersDefinition,
} from "../../users/entities/users";
import {
  isIpAllowed,
  normalizeIp,
  parseIpEntry,
} from "../../clients/services/ip-restriction";

export const ADMIN_IP_NOT_ALLOWED = "ADMIN_IP_NOT_ALLOWED";

// One-time link the admin receives by email to authorize the IP they are
// currently browsing from. Signed with the signatures secret and short-lived.
const TOKEN_KIND = "admin_ip_authorization";
const TOKEN_TTL_SECONDS = 60 * 30; // 30 minutes

type AdminIpToken = {
  kind: typeof TOKEN_KIND;
  user_id: string;
  ip: string;
};

const getAllowedIps = (user?: Users | null): string[] =>
  (user?.admin_security as AdminSecurity)?.ip_restriction?.allowed_ips || [];

/** Pure: add a (normalized) IP to an allowlist, de-duplicated, order preserved. */
export const addIpToAllowlist = (existing: string[], rawIp: string): string[] => {
  const ip = parseIpEntry(rawIp || "");
  if (!ip) return existing.slice();
  const normalized = existing
    .map((e) => parseIpEntry(e))
    .filter((e): e is string => !!e);
  return Array.from(new Set([...normalized, ip]));
};

/** Pure: remove an IP from an allowlist (matching on the normalized form). */
export const removeIpFromAllowlist = (
  existing: string[],
  rawIp: string
): string[] => {
  const ip = parseIpEntry(rawIp || "");
  if (!ip) return existing.slice();
  return existing.filter((e) => parseIpEntry(e) !== ip);
};

/**
 * Gate for the platform-administration data routes. A SYSADMIN may only reach
 * them from an IP they have previously authorized. A non-allowed IP throws a
 * Forbidden error carrying ADMIN_IP_NOT_ALLOWED so the UI can offer the
 * email-authorization flow. The request/authorize routes are intentionally NOT
 * behind this gate, otherwise an admin on a new IP could never get unblocked.
 */
export const checkAdminIpAccessOrThrow = async (ctx: Context) => {
  if (ctx.role === "SYSTEM") return;
  if (!ctx.id) throw UnauthorizedError("No user in context");

  const user = await Services.Users.getUser(ctx, { id: ctx.id });
  const allowedIps = getAllowedIps(user);

  if (!isIpAllowed(ctx.ip, allowedIps)) {
    throw {
      ...ForbiddenError(
        `${ADMIN_IP_NOT_ALLOWED}: access to platform administration from ${
          normalizeIp(ctx.ip) || "unknown IP"
        } is not authorized`
      ),
      code: ADMIN_IP_NOT_ALLOWED,
    };
  }
};

export const getAdminIpAccess = async (ctx: Context) => {
  const user = await Services.Users.getUser(ctx, { id: ctx.id });
  const allowedIps = getAllowedIps(user);
  return {
    current_ip: normalizeIp(ctx.ip) || null,
    allowed: isIpAllowed(ctx.ip, allowedIps),
    allowed_ips: allowedIps,
  };
};

/**
 * Emails the logged-in admin a one-time link to authorize the IP they are
 * currently using. Proof of control of the admin's account email address is the
 * second factor that gates adding a new IP.
 */
export const requestAdminIpAuthorization = async (ctx: Context) => {
  const ip = normalizeIp(ctx.ip);
  if (!ip || !parseIpEntry(ip)) {
    throw BadRequestError("Could not determine a valid IP address to authorize");
  }

  const user = await Services.Users.getUser(ctx, { id: ctx.id });
  const email = user?.id_email;
  if (!user || !email) {
    throw BadRequestError("No email address on file for this administrator");
  }

  const token = jwt.sign(
    { kind: TOKEN_KIND, user_id: user.id, ip } as AdminIpToken,
    config.get<string>("signatures.secret"),
    { expiresIn: TOKEN_TTL_SECONDS }
  );

  const link = `${config
    .get<string>("server.domain")
    .replace(/\/$/, "")}/admin/authorize-ip?token=${encodeURIComponent(token)}`;

  const message =
    `Une connexion à l'administration de la plateforme a été demandée ` +
    `depuis l'adresse IP <b>${ip}</b>.<br/><br/>` +
    `Si vous êtes à l'origine de cette demande, autorisez cette adresse IP ` +
    `en cliquant sur le lien ci-dessous (valable 30 minutes) :<br/><br/>` +
    `<a href="${link}">Autoriser l'adresse IP ${ip}</a><br/><br/>` +
    `Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : ` +
    `aucun accès n'est accordé tant que le lien n'a pas été ouvert depuis ` +
    `votre session.`;

  await platform.PushEMail.push(ctx, email, message, {
    subject: "Autorisation d'accès à l'administration",
  });

  return { success: true, ip };
};

/**
 * Consumes the one-time link. Requires BOTH a valid signed token (proves email
 * control) AND the clicker being logged in as the very same SYSADMIN (proves
 * identity / an authenticated MFA session), then adds the IP to the allowlist.
 */
export const authorizeAdminIp = async (ctx: Context, token: string) => {
  if (!token) throw BadRequestError("Missing token");

  let decoded: AdminIpToken;
  try {
    decoded = jwt.verify(
      token,
      config.get<string>("signatures.secret")
    ) as AdminIpToken;
  } catch (e) {
    throw BadRequestError("Invalid or expired authorization link");
  }

  if (decoded.kind !== TOKEN_KIND) {
    throw BadRequestError("Invalid authorization link");
  }
  if (!ctx.id || decoded.user_id !== ctx.id) {
    throw ForbiddenError(
      "This authorization link does not belong to the current administrator"
    );
  }

  const ip = parseIpEntry(decoded.ip);
  if (!ip) throw BadRequestError("Invalid IP address in authorization link");

  const db = await platform.Db.getService();
  const user = await Services.Users.getUser(ctx, { id: ctx.id });
  if (!user) throw BadRequestError("Administrator not found");

  const allowedIps = addIpToAllowlist(getAllowedIps(user), ip);
  const admin_security: AdminSecurity = {
    ...(user.admin_security || {}),
    ip_restriction: { allowed_ips: allowedIps },
  };

  await db.update<Users>(
    ctx,
    UsersDefinition.name,
    { id: ctx.id },
    { admin_security } as Partial<Users>
  );

  return { success: true, ip, allowed_ips: allowedIps };
};

/** Lets an admin drop an IP from their own allowlist. */
export const removeAdminIp = async (ctx: Context, rawIp: string) => {
  const ip = parseIpEntry(rawIp || "");
  if (!ip) throw BadRequestError("Invalid IP address");

  const db = await platform.Db.getService();
  const user = await Services.Users.getUser(ctx, { id: ctx.id });
  if (!user) throw BadRequestError("Administrator not found");

  const allowedIps = removeIpFromAllowlist(getAllowedIps(user), ip);
  const admin_security: AdminSecurity = {
    ...(user.admin_security || {}),
    ip_restriction: { allowed_ips: allowedIps },
  };

  await db.update<Users>(
    ctx,
    UsersDefinition.name,
    { id: ctx.id },
    { admin_security } as Partial<Users>
  );

  return { success: true, allowed_ips: allowedIps };
};
