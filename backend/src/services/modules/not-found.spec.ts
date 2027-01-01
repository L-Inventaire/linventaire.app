import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "@jest/globals";
import express from "express";
import http from "http";
import { AddressInfo } from "net";
import Framework from "../../platform";
import { Ctx } from "../utils";
import Files from "./files";
import signingSessionsRoutes from "./signing-sessions/routes";

// Public urls called with unknown ids (ex. by scanners) must answer 4xx and not
// go through the error handler, which reports to Sentry.
describe("public routes with unknown ids", () => {
  let server: http.Server;
  let url = "";
  const selectOne = jest.fn<(...args: any[]) => Promise<any>>();
  const s3Download = jest.fn<(key: string) => Promise<Buffer>>();
  const onError = jest.fn();

  beforeAll(async () => {
    const fw = Framework as any;
    fw.Db = { getService: async () => ({ createTable: jest.fn(), selectOne }) };
    fw.LoggerDb = { get: () => ({ info: jest.fn(), error: jest.fn() }) };
    fw.TriggersManager = {
      registerEntities: jest.fn(),
      registerTrigger: jest.fn(),
    };
    fw.S3 = { download: s3Download };

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      Ctx.bind(req);
      Ctx.get(req)!.context = { role: "NOTHING" } as any;
      next();
    });
    await new Files().init(app);
    const router = express.Router();
    signingSessionsRoutes(router);
    app.use("/api/signing-sessions/v1", router);
    app.use((err: any, _req: any, res: any, _next: any) => {
      onError(err);
      res.status(500).json({ error: "Internal server error" });
    });
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  });

  afterAll(() => {
    server.close();
  });

  beforeEach(() => {
    selectOne.mockReset().mockResolvedValue(null);
    s3Download.mockReset().mockResolvedValue(Buffer.from("png"));
    onError.mockReset();
  });

  test.each([
    ["GET", "/files/v1/abc/thumbnails/def"],
    ["GET", "/files/v1/abc/download/def"],
    ["GET", "/signing-sessions/v1/zzz/download"],
    ["POST", "/signing-sessions/v1/zzz/sign"],
    ["POST", "/signing-sessions/v1/zzz/view"],
    ["POST", "/signing-sessions/v1/zzz/cancel"],
  ])("%s %s answers 404", async (method, path) => {
    const res = await fetch(url + path, { method });
    expect(res.status).toBe(404);
    expect(onError).not.toHaveBeenCalled();
    expect(s3Download).not.toHaveBeenCalled();
  });

  test("expired or unsigned sessions answer 400", async () => {
    for (const session of [{ expired: true }, { state: "viewed" }]) {
      selectOne.mockResolvedValue(session);
      const res = await fetch(`${url}/signing-sessions/v1/zzz/download`);
      expect(res.status).toBe(400);
    }
    expect(onError).not.toHaveBeenCalled();
  });

  test("serves existing thumbnails only", async () => {
    selectOne.mockResolvedValue({ has_thumbnail: false });
    const none = await fetch(`${url}/files/v1/abc/thumbnails/def`);
    expect(none.status).toBe(404);

    selectOne.mockResolvedValue({ has_thumbnail: true });
    const res = await fetch(`${url}/files/v1/abc/thumbnails/def`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    expect(await res.text()).toBe("png");
  });

  test("a stored file that disappeared is still reported", async () => {
    selectOne.mockResolvedValue({ has_thumbnail: true });
    s3Download.mockRejectedValue(new Error("NoSuchKey"));
    const res = await fetch(`${url}/files/v1/abc/thumbnails/def`);
    expect(res.status).toBe(500);
    expect(onError).toHaveBeenCalled();
  });
});
