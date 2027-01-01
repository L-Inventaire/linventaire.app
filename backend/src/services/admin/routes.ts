import { Router } from "express";
import { checkMfa, checkRole } from "../common";
import { Ctx } from "../utils";
import { getTenant, listTenants } from "./services/tenants";
import {
  authorizeAdminIp,
  checkAdminIpAccessOrThrow,
  getAdminIpAccess,
  removeAdminIp,
  requestAdminIpAuthorization,
} from "./services/ip-access";

// Restricts the admin data routes to IPs the administrator has authorized.
// Placed AFTER checkRole/checkMfa, and never on the request/authorize routes,
// so an admin on a new IP can still unblock themselves by email.
const checkAdminIpAccess =
  () =>
  async (req: any, res: any, next: () => void) => {
    await checkAdminIpAccessOrThrow(Ctx.get(req)!.context);
    next();
  };

// Platform administration: only for users with the SYSADMIN role (set in database)
export default (router: Router) => {
  router.get("/status", (req, res) => {
    res.json("ok");
  });

  // --- IP access management (NOT behind the IP gate on purpose) ---

  // Current IP and the administrator's authorized IPs.
  router.get("/ip-access", checkRole("SYSADMIN"), checkMfa(), async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    res.json(await getAdminIpAccess(ctx));
  });

  // Email a one-time link to authorize the IP the admin is currently using.
  router.post(
    "/ip-access/request",
    checkRole("SYSADMIN"),
    checkMfa(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await requestAdminIpAuthorization(ctx));
    }
  );

  // Consume the one-time link (requires the same logged-in admin + valid token).
  router.post(
    "/ip-access/authorize",
    checkRole("SYSADMIN"),
    checkMfa(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await authorizeAdminIp(ctx, req.body?.token));
    }
  );

  // Remove an IP from the administrator's own allowlist.
  router.delete(
    "/ip-access",
    checkRole("SYSADMIN"),
    checkMfa(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await removeAdminIp(ctx, req.body?.ip));
    }
  );

  // --- Admin data routes (IP-restricted) ---

  router.get(
    "/tenants",
    checkRole("SYSADMIN"),
    checkMfa(),
    checkAdminIpAccess(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await listTenants(ctx));
    }
  );

  router.get(
    "/tenants/:id",
    checkRole("SYSADMIN"),
    checkMfa(),
    checkAdminIpAccess(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await getTenant(ctx, req.params.id));
    }
  );
};
