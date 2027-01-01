import config from "config";
import _ from "lodash";
import platform from "../../../platform";
import {
  Context,
  createContext,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../../types";
import Services from "../../index";
import Clients, { ClientsDefinition } from "../entities/clients";
import { getActiveClients } from "./active-clients";

export const COMPANY_REQUIRED = "COMPANY_REQUIRED";
export const COMPANY_NOT_FINALIZED = "COMPANY_NOT_FINALIZED";

// Companies created before the onboarding existed have no status: finalized
export const isOnboardingPending = (client: Pick<Clients, "onboarding">) =>
  client.onboarding?.status === "pending";

/**
 * Status of a new company. The verification is only required where SuperPDP is
 * configured, otherwise nobody could finish the creation.
 */
export const getInitialOnboarding = (): Clients["onboarding"] => ({
  status:
    config.get<string>("e_invoicing.superpdp.client_id") &&
    config.get<string>("e_invoicing.superpdp.client_secret")
      ? "pending"
      : "completed",
  updated_at: Date.now(),
});

/**
 * A user has access to nothing but the onboarding routes until they are a
 * member of a finalized company. A company that is not finalized can't be used.
 */
export const checkCompanyOrThrow = async (ctx: Context, clientId?: string) => {
  // API keys can only be created in a finalized company
  if (ctx.role === "SYSTEM" || ctx.role === "API") return;
  if (!ctx.id) throw UnauthorizedError("No user in context");

  const clients = await getActiveClients(ctx.id);
  const pending = clients.filter(isOnboardingPending);

  if (pending.some((c) => c.id === clientId)) {
    throw {
      ...ForbiddenError("The creation of this company must be finalized first"),
      code: COMPANY_NOT_FINALIZED,
    };
  }
  if (clients.length > pending.length) return;
  // Platform administrators may belong to no company
  if (ctx.role === "SYSADMIN" || ctx.role === "SYSAGENT") return;

  throw {
    ...ForbiddenError("You must join or create a company first"),
    code: pending.length ? COMPANY_NOT_FINALIZED : COMPANY_REQUIRED,
  };
};

/**
 * Finalizes a company, does nothing if it already is.
 * @returns the company if it was just finalized
 */
export const finalizeOnboarding = async (
  clientId: string,
  status: "completed" | "postponed"
): Promise<Clients | null> => {
  const ctx = createContext("onboarding", "SYSTEM");
  const db = await platform.Db.getService();
  const client = await db.selectOne<Clients>(ctx, ClientsDefinition.name, {
    id: clientId,
  });
  if (!client) throw NotFoundError("Client not found");
  if (!isOnboardingPending(client)) return null;

  await db.update<Clients>(
    ctx,
    ClientsDefinition.name,
    { id: clientId },
    { onboarding: { status, updated_at: Date.now() } }
  );
  return client;
};

/**
 * "I'll do it later": gives access to the company, and asks the support to
 * contact the user about the verification.
 */
export const postponeOnboarding = async (ctx: Context, clientId: string) => {
  const client = await finalizeOnboarding(clientId, "postponed");
  if (!client) return { success: true };

  const user = await Services.Users.getUser(
    { ...ctx, role: "SYSTEM" },
    { id: ctx.id }
  );
  const { company, address } = client;
  const lines: [string, string | undefined][] = [
    ["Entreprise", company?.name],
    ["Nom légal", company?.legal_name],
    ["SIRET", company?.registration_number],
    ["Numéro de TVA", company?.tax_number],
    [
      "Adresse",
      _.compact([
        address?.address_line_1,
        address?.address_line_2,
        address?.zip,
        address?.city,
        address?.country,
      ]).join(", "),
    ],
    ["Contact", user?.full_name],
    ["E-mail", user?.id_email],
    ["Téléphone", user?.id_phone],
    ["Identifiant", client.id],
  ];
  const sent = await platform.PushEMail.push(
    { ...ctx, lang: "fr" },
    config.get<string>("email.support"),
    [
      "Un client a créé son entreprise et préfère s'occuper plus tard de la vérification d'identité SuperPDP. Il faut le recontacter pour activer la facturation électronique.",
      // Typed by the user: never trust it as HTML
      lines
        .filter(([, value]) => value)
        .map(([label, value]) => `<b>${label} :</b> ${_.escape(value)}`)
        .join("<br/>"),
    ].join("<br/><br/>"),
    {
      subject: `À recontacter : ${company?.name || client.id} (facturation électronique)`,
    }
  );
  // The user must not be blocked by our own email
  if (!sent) {
    platform.LoggerDb.get("onboarding").error(
      ctx,
      `Support email not sent for company ${client.id}`
    );
  }
  return { success: true };
};
