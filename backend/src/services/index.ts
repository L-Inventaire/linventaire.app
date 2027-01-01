import * as Sentry from "@sentry/node";
import config from "config";
import { Express } from "express";
import http from "http";
import Framework from "../platform/index";
import AdminService from "./admin";
import AuthService from "./auth";
import ClientsService from "./clients";
import MigrationsService from "./migrations";
import AccountingService from "./modules/accounting";
import ArticlesService from "./modules/articles";
import CommentsService from "./modules/comments";
import ContactsService from "./modules/contacts";
import CRM from "./modules/crm";
import DevelopersService from "./developers";
import { apiCallsLogger } from "./developers/services/api-calls";
import DataAnalysisService from "./modules/data-analysis";
import DataExportService from "./modules/data-export";
import FieldsService from "./modules/fields";
import FilesService from "./modules/files";
import InvoicesService from "./modules/invoices";
import NotificationsService from "./modules/notifications";
import ServiceService from "./modules/service";
import SigningSessionService from "./modules/signing-sessions";
import StatisticsService from "./modules/statistics";
import StockService from "./modules/stock";
import TagsService from "./modules/tags";
import { createRateLimiter } from "./rate-limiter";
import RestService from "./rest";
import EventsService from "./system";
import UsersService from "./users";
import { Ctx, getRequestIp, secureExpress, useCtx } from "./utils";
import { createContext } from "../types";
import EInvoicesService from "./modules/e-invoices";

export default class Services {
  private static internalApp: Express;
  public static internalServer: http.Server;
  public static Auth: AuthService;
  public static Users: UsersService;
  public static Notifications: NotificationsService;
  public static Clients: ClientsService;
  public static Events: EventsService;
  public static Contacts: ContactsService;
  public static SignatureSessions: SigningSessionService;
  public static DataAnalysis: DataAnalysisService;
  public static Articles: ArticlesService;
  public static Invoices: InvoicesService;
  public static Stock: StockService;
  public static Service: StockService;
  public static Accounting: AccountingService;
  public static Tags: TagsService;
  public static Fields: FieldsService;
  public static Files: FilesService;
  public static Comments: CommentsService;
  public static Rest: RestService;
  public static Statistics: StatisticsService;
  public static DataExport: DataExportService;
  public static Migrations: MigrationsService;
  public static CRM: CRM;
  public static EInvoices: EInvoicesService;
  public static Developers: DevelopersService;
  public static Admin: AdminService;

  static async init() {
    console.log("Initializing application services...");

    Services.internalApp = secureExpress();

    // In case of missing Content-Type, default to json
    Services.internalApp.use((req, res, next) => {
      if (!req.headers["content-type"]) {
        req.headers["content-type"] = "application/json";
      }
      next();
    });

    useCtx(Services.internalApp);

    const limiter = await createRateLimiter("none", {
      points: 50000,
      duration: 60,
    });

    Services.internalApp.use(async (req, res, next) => {
      const ctx = Ctx.get(req)!.context;
      if (!ctx) {
        throw new Error("Context not found");
      }
      try {
        await limiter.consume(req.ip || "unknown");
        next();
      } catch (e: any) {
        console.error(e);
        // Save the error in the database
        Framework.LoggerDb.get("api-gateway").error(ctx, e);
        if (res)
          res.status(429).send({ error: "Too Many Requests", id: ctx.req_id });
        return;
      }
    });

    // History of the calls made with api keys
    Services.internalApp.use(apiCallsLogger);

    Services.Auth = await new AuthService().init(Services.internalApp);
    Services.Users = await new UsersService().init(Services.internalApp);
    Services.Notifications = await new NotificationsService().init(
      Services.internalApp
    );
    Services.Clients = await new ClientsService().init(Services.internalApp);
    Services.Contacts = await new ContactsService().init(Services.internalApp);
    Services.SignatureSessions = await new SigningSessionService().init(
      Services.internalApp
    );
    Services.Articles = await new ArticlesService().init(Services.internalApp);
    Services.Invoices = await new InvoicesService().init(Services.internalApp);
    Services.Stock = await new StockService().init(Services.internalApp);
    Services.Service = await new ServiceService().init(Services.internalApp);
    Services.Accounting = await new AccountingService().init(
      Services.internalApp
    );
    Services.Tags = await new TagsService().init(Services.internalApp);
    Services.Fields = await new FieldsService().init(Services.internalApp);
    Services.Files = await new FilesService().init(Services.internalApp);
    Services.Comments = await new CommentsService().init(Services.internalApp);
    Services.Events = await new EventsService().init(Services.internalApp);
    Services.Rest = await new RestService().init(Services.internalApp);
    Services.CRM = await new CRM().init(Services.internalApp);
    Services.Statistics = await new StatisticsService().init(
      Services.internalApp
    );
    Services.DataExport = await new DataExportService().init(
      Services.internalApp
    );
    Services.DataAnalysis = await new DataAnalysisService().init(
      Services.internalApp
    );
    Services.EInvoices = await new EInvoicesService().init(
      Services.internalApp
    );
    Services.Developers = await new DevelopersService().init(
      Services.internalApp
    );
    Services.Admin = await new AdminService().init(Services.internalApp);

    // This will be done in parallel
    new MigrationsService().init(Services.internalApp);

    // Return json on 404
    Services.internalApp.use((req, res) => {
      res.status(404).json({
        error: "Not found",
      });
    });

    Sentry.setupExpressErrorHandler(Services.internalApp);

    // Return json on 500
    // Note: 4 params are needed for Express to recognize this as an error handler
    Services.internalApp.use((err: any, req: any, res: any, _next: any) => {
      const ctx = Ctx.get(req)!.context || ({} as any);
      console.error(err);
      console.log(`Error in request ${ctx.req_id}:`, err);
      Framework.LoggerDb.get("api-gateway").error(ctx, err);
      const status = err.status || postgresErrorStatus(err) || 500;
      res.status(status).json({
        error:
          status < 500 ? err.error || "Bad Request" : "Internal server error",
        message: err.message,
        ...(err.status && err.code ? { code: err.code } : {}),
        id: ctx.req_id,
      });
    });

    const port = config.get<string>("server.port");
    const server = http.createServer(Services.internalApp);

    console.log("Initializing socket server...");

    // Only let users join the realtime room of clients they belong to
    // (also enforces the client IP allowlist)
    Framework.Socket.setClientRoomAuthorizer(({ userId, clientId, request }) =>
      Services.Clients.checkUserRoles(
        {
          ...createContext(userId, "USER"),
          client_id: clientId,
          ip: getRequestIp(request, Services.internalApp.get("trust proxy fn")),
        },
        clientId,
        ["ANY"]
      )
    );

    await Framework.Socket.create(server);

    this.internalServer = server.listen(port, () => {
      console.log(`Internal server listening on port ${port}`);
    });

    console.log("Finished initializing application services...");
  }
}

/**
 * Postgres errors caused by the data sent by the client: invalid value (class 22)
 * or constraint violation (class 23, ex. duplicate key)
 */
const postgresErrorStatus = (err: any): number | null => {
  const code = typeof err?.code === "string" ? err.code : "";
  if (!/^[0-9A-Z]{5}$/.test(code)) return null;
  if (code.startsWith("22")) return 400;
  if (code.startsWith("23")) return 409;
  return null;
};
