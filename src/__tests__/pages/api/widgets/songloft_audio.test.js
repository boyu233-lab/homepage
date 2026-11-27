import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("utils/auth", () => ({ withAuth: (handler) => handler }));
vi.mock("utils/logger", () => ({ default: () => ({ error: vi.fn() }) }));

function makeRes() {
  return {
    headers: {},
    setHeader(key, value) {
      this.headers[key] = value;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.payload = body;
      return this;
    },
  };
}

async function call(query, req = { method: "GET", headers: {}, query }) {
  const handler = (await import("pages/api/widgets/songloft_audio")).default;
  const res = makeRes();
  await handler(req, res);
  return res;
}

describe("pages/api/widgets/songloft_audio", () => {
  beforeEach(() => {
    delete process.env.HOMEPAGE_SONGLOFT_URL;
    delete process.env.HOMEPAGE_SONGLOFT_USER;
    delete process.env.HOMEPAGE_SONGLOFT_PASSWORD;
    delete process.env.HOMEPAGE_SONGLOFT_SUBSONIC_PATH;
  });

  it("只接受正整数歌曲 id", async () => {
    const res = await call({ id: "../etc/passwd" });
    expect(res.code).toBe(400);
    expect(res.payload.error).toBe("invalid song id");
  });

  it("未配置 Songloft 时返回 503", async () => {
    const res = await call({ id: "7" });
    expect(res.code).toBe(503);
    expect(res.payload.error).toMatch(/未配置/);
  });

  it("只接受 GET 与 HEAD", async () => {
    const res = await call({ id: "7" }, { method: "POST", headers: {}, query: { id: "7" } });
    expect(res.code).toBe(405);
  });
});
