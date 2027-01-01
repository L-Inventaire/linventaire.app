import { describe, expect, jest, test } from "@jest/globals";

jest.mock("#src/platform/index", () => ({
  __esModule: true,
  default: { Redis: { getClient: () => null } },
}));
jest.mock("#src/services/rest/services/rest", () => ({ create: jest.fn() }));
jest.mock("#src/services/utils", () => ({ Ctx: {} }));

import { limitCollect } from "./routes";

const call = async (ip: string) => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  const next = jest.fn();
  await limitCollect({ ip } as any, res, next);
  return { res, next };
};

describe("limitCollect", () => {
  test("refuses the 6th submission of the same IP only", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await call("1.1.1.1")).next).toHaveBeenCalled();
    }
    const { res, next } = await call("1.1.1.1");
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(429);
    expect((await call("2.2.2.2")).next).toHaveBeenCalled();
  });
});
