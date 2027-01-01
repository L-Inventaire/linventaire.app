import config from "config";
import jwt from "jsonwebtoken";
import NodeCache from "node-cache";
import platform from "../../../platform";
import {
  BadRequestError,
  Context,
  createContext,
  ForbiddenError,
  UnauthorizedError,
} from "../../../types";
import Clients, { ClientsDefinition } from "../../clients/entities/clients";
import ClientsUsers, {
  ClientsUsersDefinition,
} from "../../clients/entities/clients-users";
import {
  addIpToAllowlist,
  invalidateClientSecurityCache,
  IP_NOT_ALLOWED,
  isIpAllowed,
  isIpRestrictionEnabled,
  normalizeIp,
  parseIpEntry,
  toTrustedEntry,
} from "../../clients/services/ip-restriction";
import { createRateLimiter, RateLimiterAbstract } from "../../rate-limiter";
import Users, { UsersDefinition } from "../entities/users";

const TOKEN_KIND = "ip_authorization";
const TOKEN_TTL_SECONDS = 60 * 30; // 30 minutes

type IpToken = { kind: typeof TOKEN_KIND; user_id: string; ip: string };

const getUserIps = (user: Pick<Users, "security">): string[] =>
  user.security?.ip_restriction?.allowed_ips || [];

/**
 * Pure: can this user connect from this IP?
 * - "first": no IP known yet for the user, this one is trusted and must be saved
 * - "blocked": the IP must first be authorized from the link sent by email
 */
export const decideIpAccess = (
  ip: string | undefined,
  user: Pick<Users, "security" | "role">,
  clients: Pick<Clients, "security">[]
): "allowed" | "first" | "blocked" => {
  const userIps = getUserIps(user);
  if (!userIps.length && toTrustedEntry(ip)) return "first";
  if (isIpAllowed(ip, userIps)) return "allowed";
  if (
    clients.some((c) =>
      isIpAllowed(ip, c.security?.ip_restriction?.allowed_ips || [])
    )
  )
    return "allowed";

  // Platform administrators are always restricted, whatever their companies choose
  const restricted =
    user.role === "SYSADMIN" ||
    clients.some((c) => isIpRestrictionEnabled(c.security));
  return restricted ? "blocked" : "allowed";
};

// Only positive decisions are cached, so that an authorization applies right away
const allowedCache = new NodeCache({ stdTTL: 60 });

const systemCtx = () => createContext("ip-access", "SYSTEM");

const getActiveClients = async (userId: string): Promise<Clients[]> => {
  const db = await platform.Db.getService();
  const memberships = await db.select<ClientsUsers>(
    systemCtx(),
    ClientsUsersDefinition.name,
    { user_id: userId, active: true }
  );
  const clients = await Promise.all(
    memberships.map((m) =>
      db.selectOne<Clients>(systemCtx(), ClientsDefinition.name, {
        id: m.client_id,
      })
    )
  );
  return clients.filter(Boolean);
};

const addUserIp = async (user: Users, ip: string) => {
  const db = await platform.Db.getService();
  await db.update<Users>(
    systemCtx(),
    UsersDefinition.name,
    { id: user.id },
    {
      security: {
        ...(user.security || {}),
        ip_restriction: {
          allowed_ips: addIpToAllowlist(getUserIps(user), ip),
        },
      },
    }
  );
};

/**
 * Gate of every authenticated request and of the login itself. From an unknown
 * IP, the user receives a link by email to authorize it and the request is
 * refused with the IP_NOT_ALLOWED code.
 * API keys follow their own rule (checkApiIpAccessOrThrow).
 */
export const checkUserIpAccessOrThrow = async (ctx: Context) => {
  if (ctx.role === "SYSTEM" || ctx.role === "API") return;
  if (!ctx.id) throw UnauthorizedError("No user in context");

  const cacheKey = `${ctx.id}|${normalizeIp(ctx.ip)}`;
  if (allowedCache.get(cacheKey)) return;

  const db = await platform.Db.getService();
  const user = await db.selectOne<Users>(systemCtx(), UsersDefinition.name, {
    id: ctx.id,
  });
  if (!user) throw UnauthorizedError("User not found");

  const decision = decideIpAccess(
    ctx.ip,
    user,
    await getActiveClients(user.id)
  );
  if (decision === "blocked") {
    await sendIpAuthorizationEmail(ctx, user);
    throw {
      ...ForbiddenError(
        `${IP_NOT_ALLOWED}: access from ${
          normalizeIp(ctx.ip) || "unknown IP"
        } must be authorized from the link sent by email`
      ),
      code: IP_NOT_ALLOWED,
    };
  }
  if (decision === "first") await addUserIp(user, toTrustedEntry(ctx.ip));
  allowedCache.set(cacheKey, true);
};

// A blocked page sends many requests: one email every 2 minutes at most
let emailLimiter: RateLimiterAbstract | null = null;

const sendIpAuthorizationEmail = async (ctx: Context, user: Users) => {
  const ip = toTrustedEntry(ctx.ip);
  if (!ip || !user.id_email) return;

  emailLimiter ||= await createRateLimiter("ip-authorization-email", {
    points: 1,
    duration: 120,
  });
  try {
    await emailLimiter.consume(`${user.id}|${ip}`);
  } catch (e) {
    return;
  }

  const token = jwt.sign(
    { kind: TOKEN_KIND, user_id: user.id, ip } as IpToken,
    config.get<string>("signatures.secret"),
    { expiresIn: TOKEN_TTL_SECONDS }
  );
  const link = `${config
    .get<string>("server.domain")
    .replace(/\/$/, "")}/authorize-ip?token=${encodeURIComponent(token)}`;

  const mailCtx = {
    ...ctx,
    lang: user.preferences?.language || ctx.lang,
  };
  await platform.PushEMail.push(
    mailCtx,
    user.id_email,
    platform.I18n.t(mailCtx, "emails.ip_authorization.message", {
      replacements: { ip: normalizeIp(ctx.ip), link },
    }),
    { subject: platform.I18n.t(mailCtx, "emails.ip_authorization.subject") }
  );
};

/**
 * Consumes the link sent by email, which proves the control of the mailbox. No
 * session is needed: the user can't log in before the IP is authorized.
 * The IP is trusted for the user and for all of their companies.
 */
export const authorizeIp = async (token: string) => {
  let decoded: IpToken;
  try {
    decoded = jwt.verify(
      token || "",
      config.get<string>("signatures.secret")
    ) as IpToken;
  } catch (e) {
    throw BadRequestError("Invalid or expired authorization link");
  }
  const ip = parseIpEntry(decoded.ip);
  if (decoded.kind !== TOKEN_KIND || !ip) {
    throw BadRequestError("Invalid authorization link");
  }

  const db = await platform.Db.getService();
  const user = await db.selectOne<Users>(systemCtx(), UsersDefinition.name, {
    id: decoded.user_id,
  });
  if (!user) throw BadRequestError("Invalid authorization link");

  await addUserIp(user, ip);
  for (const client of await getActiveClients(user.id)) {
    await db.update<Clients>(
      systemCtx(),
      ClientsDefinition.name,
      { id: client.id },
      {
        security: {
          ...(client.security || {}),
          ip_restriction: {
            ...(client.security?.ip_restriction || {}),
            enabled: isIpRestrictionEnabled(client.security),
            allowed_ips: addIpToAllowlist(
              client.security?.ip_restriction?.allowed_ips || [],
              ip
            ),
          },
        },
      } as Partial<Clients>
    );
    invalidateClientSecurityCache(client.id);
  }

  return { success: true, ip };
};
