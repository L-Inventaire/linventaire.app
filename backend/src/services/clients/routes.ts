import { Router } from "express";
import { checkClientRoles, checkRole, denyApiKeys } from "../common";
import { Ctx } from "../utils";
import {
  createClient,
  getClient,
  getLogo,
  updateClient,
} from "./services/client";
import { getClients, getInvitations } from "./services/client-roles";
import { postponeOnboarding } from "./services/onboarding";
import { normalizeIp } from "./services/ip-restriction";
import {
  acceptInvitation,
  getUsers,
  removeUser,
  setUser,
} from "./services/client-users";

// These routes are used to join, create and set up a company: they must work before
// the user belongs to a finalized company
export default (router: Router) => {
  router.get("/status", (req, res) => {
    res.json("ok");
  });

  // Used by owners to know which IP to allow
  router.get("/my-ip", checkRole("USER", { onboarding: true }), async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    res.json({ ip: normalizeIp(ctx.ip) });
  });

  router.get("/clients", checkRole("USER", { onboarding: true }), async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    const clients = await getClients(ctx);
    // An api key only gives access to the company it was created for
    res.json(
      ctx.role === "API"
        ? clients.filter((c) => c.client_id === ctx.api_key?.client_id)
        : clients
    );
  });

  router.get(
    "/invitations",
    checkRole("USER", { onboarding: true }),
    denyApiKeys(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await getInvitations(ctx));
    }
  );

  router.post(
    "/invitations/:clientId/:action",
    checkRole("USER", { onboarding: true }),
    denyApiKeys(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(
        await acceptInvitation(
          ctx,
          req.params.clientId,
          req.params.action === "accept" ? true : false
        )
      );
    }
  );

  router.post(
    "/clients",
    checkRole("USER", { onboarding: true }),
    denyApiKeys(),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await createClient(ctx, req.body));
    }
  );

  router.get(
    "/clients/:clientId",
    checkRole("USER", { onboarding: true }),
    checkClientRoles([]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await getClient(ctx, req.params.clientId as string));
    }
  );

  router.post(
    "/clients/:clientId",
    checkRole("USER", { onboarding: true }),
    checkClientRoles(["CLIENT_MANAGE"]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(
        await updateClient(ctx, req.params.clientId as string, req.body)
      );
    }
  );

  // "I'll do the SuperPDP verification later"
  router.post(
    "/clients/:clientId/onboarding/postpone",
    checkRole("USER", { onboarding: true }),
    denyApiKeys(),
    checkClientRoles(["CLIENT_MANAGE"]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await postponeOnboarding(ctx, req.params.clientId as string));
    }
  );

  router.get(
    "/clients/:clientId/users",
    checkRole("USER", { onboarding: true }),
    checkClientRoles([]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(await getUsers(ctx, req.params.clientId as string));
    }
  );

  router.post(
    "/clients/:clientId/users/:userId",
    checkRole("USER", { onboarding: true }),
    checkClientRoles(["CLIENT_MANAGE"]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(
        await setUser(
          ctx,
          req.params.clientId as string,
          req.params.userId as string,
          { list: req.body.roles }
        )
      );
    }
  );

  router.delete(
    "/clients/:clientId/users/:userId",
    checkRole("USER", { onboarding: true }),
    checkClientRoles(["CLIENT_MANAGE"]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      res.json(
        await removeUser(
          ctx,
          req.params.clientId as string,
          req.params.userId as string
        )
      );
    }
  );

  router.get(
    "/clients/:clientId/logo",
    checkRole("NOTHING"),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      const img = await getLogo(ctx, req.params.clientId as string);
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": img.length,
      });
      res.end(img);
    }
  );
};
