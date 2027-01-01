import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import config from "config";
import jwt from "jsonwebtoken";
import platform from "../../../platform";
import { authorizeIp, checkUserIpAccessOrThrow } from "./ip-access";

const store: { [table: string]: any[] } = {};
const push = jest.fn<(...args: any[]) => Promise<boolean>>();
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
(platform as any).I18n = {
  t: (_: any, key: string, o: any) => JSON.stringify({ key, ...o }),
};

const ips = (list: string[], enabled?: boolean) => ({
  ip_restriction: { allowed_ips: list, enabled },
});
let count = 0;
let id = "";
const access = (ip: string, role = "USER") =>
  checkUserIpAccessOrThrow({ id, role, ip } as any);
const setup = (user: any, clients: any[] = []) => {
  store.users = [{ id, id_email: "a@b.c", role: "USER", ...user }];
  store.clients = clients.map((security, i) => ({ id: `c${i}`, security }));
  store.clients_users = clients.map((_, i) => ({
    user_id: id,
    client_id: `c${i}`,
    active: true,
  }));
};
const emailedToken = () =>
  decodeURIComponent(
    JSON.parse(push.mock.calls[0][2]).replacements.link.split("token=")[1]
  );
const blocked = { status: 403, code: "IP_NOT_ALLOWED" };

describe("checkUserIpAccessOrThrow", () => {
  beforeEach(() => {
    id = `user-${++count}`; // The decisions are cached by user
    push.mockReset();
  });

  test("trusts the first IP, then blocks the others and sends one email", async () => {
    setup({}, [ips([], true)]);
    await access("1.1.1.1");
    expect(store.users[0].security.ip_restriction.allowed_ips).toEqual([
      "1.1.1.1",
    ]);
    await access("1.1.1.1");
    await expect(access("2.2.2.2")).rejects.toMatchObject(blocked);
    await expect(access("2.2.2.2")).rejects.toMatchObject(blocked);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1]).toBe("a@b.c");
  });

  test("is enabled by default, also for the owners", async () => {
    setup({ security: ips(["1.1.1.1"]) }, [null]);
    await expect(access("2.2.2.2")).rejects.toMatchObject(blocked);
  });

  test("accepts the IPs of any of the companies", async () => {
    setup({ security: ips(["1.1.1.1"]) }, [
      ips([], true),
      ips(["2.2.2.0/24"], true),
    ]);
    await access("2.2.2.2");
    await expect(access("3.3.3.3")).rejects.toMatchObject(blocked);
  });

  test("ignores the companies the user left", async () => {
    setup({ security: ips(["1.1.1.1"]) }, [
      ips([], true),
      ips(["2.2.2.2"], true),
    ]);
    store.clients_users[1].active = false;
    await expect(access("2.2.2.2")).rejects.toMatchObject(blocked);
  });

  test("does nothing when all the companies disabled it", async () => {
    setup({ security: ips(["1.1.1.1"]) }, [ips([], false)]);
    await access("2.2.2.2");
  });

  test("always applies to the platform administrators", async () => {
    setup({ role: "SYSADMIN", security: ips(["1.1.1.1"]) }, [ips([], false)]);
    await expect(access("2.2.2.2", "SYSADMIN")).rejects.toMatchObject(blocked);
  });

  test("API keys are not concerned", async () => {
    setup({ security: ips(["1.1.1.1"]) }, [ips([], true)]);
    await access("2.2.2.2", "API");
    expect(push).not.toHaveBeenCalled();
  });

  test("the link trusts the IP for the user and all their companies", async () => {
    setup({ security: ips(["1.1.1.1"]) }, [
      ips(["9.9.9.9"], true),
      ips([], false),
    ]);
    await expect(access("2.2.2.2")).rejects.toMatchObject(blocked);
    await authorizeIp(emailedToken());
    await access("2.2.2.2");
    expect(store.users[0].security).toEqual(ips(["1.1.1.1", "2.2.2.2"]));
    expect(store.clients[0].security).toEqual(ips(["9.9.9.9", "2.2.2.2"], true));
    expect(store.clients[1].security).toEqual(ips(["2.2.2.2"], false));
  });

  test("IPv6: trusts the /64 network", async () => {
    setup({}, [ips([], true)]);
    await access("2001:db8:1:2:aaaa::1");
    await access("2001:db8:1:2:bbbb::9");
    await expect(access("2001:db8:1:3::1")).rejects.toMatchObject(blocked);
  });

  test("refuses forged links and tokens made for something else", async () => {
    setup({});
    const payload = { kind: "ip_authorization", user_id: id, ip: "2.2.2.2" };
    const secret = config.get<string>("signatures.secret");
    for (const token of [
      "",
      undefined,
      jwt.sign(payload, "other"),
      jwt.sign({ ...payload, kind: "other" }, secret),
      jwt.sign({ ...payload, ip: "nope" }, secret),
      jwt.sign(payload, secret, { expiresIn: -1 }),
    ]) {
      await expect(authorizeIp(token)).rejects.toMatchObject({ status: 400 });
    }
    expect(store.users[0].security).toBeUndefined();
  });
});
