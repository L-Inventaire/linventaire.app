import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import platform from "../../../platform";
import Services from "../../index";
import {
  checkCompanyOrThrow,
  finalizeOnboarding,
  postponeOnboarding,
} from "./onboarding";

const store: { [table: string]: any[] } = {};
const push = jest.fn<(...args: any[]) => Promise<boolean>>();
const error = jest.fn();
const match = (row: any, where: any) =>
  Object.keys(where).every((k) => row[k] === where[k]);

(platform as any).Db = {
  getService: async () => ({
    select: async (_: any, table: string, where: any) =>
      store[table].filter((r) => match(r, where)),
    selectOne: async (_: any, table: string, where: any) =>
      store[table].find((r) => match(r, where)) || null,
    update: async (_: any, table: string, where: any, changes: any) =>
      store[table]
        .filter((r) => match(r, where))
        .forEach((r) => Object.assign(r, changes)),
  }),
};
(platform as any).PushEMail = { push };
(platform as any).LoggerDb = { get: () => ({ error }) };
(Services as any).Users = {
  getUser: async () => ({ full_name: "Jane", id_email: "jane@acme.fr" }),
};

const ctx = (role = "USER") => ({ id: "u", role } as any);
// One company by status, null for those created before the onboarding
const setup = (statuses: (string | null)[]) => {
  store.clients = statuses.map((status, i) => ({
    id: `c${i}`,
    company: { name: "<b>Acme</b>" },
    onboarding: status && { status },
  }));
  store.clients_users = statuses.map((_, i) => ({
    user_id: "u",
    client_id: `c${i}`,
    active: true,
  }));
};
const required = { status: 403, code: "COMPANY_REQUIRED" };
const notFinalized = { status: 403, code: "COMPANY_NOT_FINALIZED" };

beforeEach(() => {
  push.mockReset().mockResolvedValue(true);
  error.mockReset();
});

describe("checkCompanyOrThrow", () => {
  test("refuses a user without company, or who left it", async () => {
    setup([]);
    await expect(checkCompanyOrThrow(ctx())).rejects.toMatchObject(required);
    setup([null]);
    store.clients_users[0].active = false;
    await expect(checkCompanyOrThrow(ctx())).rejects.toMatchObject(required);
  });

  test("accepts finalized companies", async () => {
    for (const status of [null, "completed", "postponed"]) {
      setup([status]);
      await checkCompanyOrThrow(ctx());
      await checkCompanyOrThrow(ctx(), "c0");
    }
  });

  test("refuses a pending company, without blocking the others", async () => {
    setup(["pending"]);
    await expect(checkCompanyOrThrow(ctx())).rejects.toMatchObject(
      notFinalized
    );
    setup(["pending", null]);
    await checkCompanyOrThrow(ctx());
    await checkCompanyOrThrow(ctx(), "c1");
    await expect(checkCompanyOrThrow(ctx(), "c0")).rejects.toMatchObject(
      notFinalized
    );
  });

  test("platform administrators need no company", async () => {
    setup([]);
    await checkCompanyOrThrow(ctx("SYSADMIN"));
  });
});

describe("finalization", () => {
  test("only changes a pending company", async () => {
    setup(["pending", "postponed", null]);
    expect(await finalizeOnboarding("c0", "completed")).toBeTruthy();
    expect(await finalizeOnboarding("c1", "completed")).toBeNull();
    expect(await finalizeOnboarding("c2", "completed")).toBeNull();
    expect(store.clients.map((c) => c.onboarding?.status)).toEqual([
      "completed",
      "postponed",
      undefined,
    ]);
  });

  test("postponing emails the support once, with escaped values", async () => {
    setup(["pending"]);
    await postponeOnboarding(ctx(), "c0");
    await postponeOnboarding(ctx(), "c0");
    await checkCompanyOrThrow(ctx(), "c0");
    expect(push).toHaveBeenCalledTimes(1);
    const [, to, message] = push.mock.calls[0];
    expect(to).toBe("contact@linventaire.app");
    expect(message).toContain("&lt;b&gt;Acme&lt;/b&gt;");
    expect(message).toContain("jane@acme.fr");
  });

  test("a failing email doesn't block the user", async () => {
    push.mockResolvedValue(false);
    setup(["pending"]);
    await postponeOnboarding(ctx(), "c0");
    await checkCompanyOrThrow(ctx(), "c0");
    expect(error).toHaveBeenCalled();
  });
});
