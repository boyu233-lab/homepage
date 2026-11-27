import { Writable } from "node:stream";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("utils/auth", () => ({ withAuth: (handler) => handler }));
// 本文件只测 handler 的音源选择逻辑，限流计数由专门的测试覆盖，这里透传避免桩对象事件链干扰。
vi.mock("utils/rate-limit", () => ({ withPublicWidgetGuard: (handler) => handler }));
vi.mock("utils/logger", () => ({ default: () => ({ error: vi.fn() }) }));

// 用原生 Writable 作为 res，stream.pipe(res) 的 on/removeListener/close 链才完整。
function makeRes() {
  const res = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  res.headers = {};
  res.statusCode = 200;
  res.payload = null;
  res.setHeader = (key, value) => { res.headers[key] = value; };
  res.status = (code) => { res.code = code; res.statusCode = code; return res; };
  res.json = (body) => { res.payload = body; return res; };
  return res;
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
    delete process.env.HOMEPAGE_SONGLOFT_URL_REMOTE;
    delete process.env.HOMEPAGE_SONGLOFT_USER;
    delete process.env.HOMEPAGE_SONGLOFT_PASSWORD;
    delete process.env.HOMEPAGE_SONGLOFT_USER_REMOTE;
    delete process.env.HOMEPAGE_SONGLOFT_PASSWORD_REMOTE;
    delete process.env.HOMEPAGE_SONGLOFT_SUBSONIC_PATH;
    delete process.env.HOMEPAGE_SONGLOFT_SUBSONIC_PATH_REMOTE;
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

  it("选择 office 时只请求公司端点，不回退家里端点", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL = "http://local.test:58091";
    process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
    process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
    process.env.HOMEPAGE_SONGLOFT_URL_REMOTE = "https://songloft.example.com";
    const stream = new ReadableStream({ start(controller) { controller.close(); } });
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      body: stream,
      headers: new Headers({ "content-type": "audio/mpeg" }),
    }));
    const res = await call({ id: "7", endpoint: "office" });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("https://songloft.example.com/api/v1/jsplugin/subsonic/rest/stream.view");
    expect(res.statusCode).toBe(200);
    delete process.env.HOMEPAGE_SONGLOFT_URL_REMOTE;
  });

  it("默认（home）只请求家里端点", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL = "http://local.test:58091";
    process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
    process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
    process.env.HOMEPAGE_SONGLOFT_URL_REMOTE = "https://songloft.example.com";
    const stream = new ReadableStream({ start(controller) { controller.close(); } });
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      body: stream,
      headers: new Headers({ "content-type": "audio/mpeg" }),
    }));
    await call({ id: "7" });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("http://local.test:58091/api/v1/jsplugin/subsonic/rest/stream.view");
    delete process.env.HOMEPAGE_SONGLOFT_URL_REMOTE;
  });

  it("选中端点不可用时返回 502 且不切到另一个 NAS", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL = "http://local.test:58091";
    process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
    process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
    process.env.HOMEPAGE_SONGLOFT_URL_REMOTE = "https://songloft.example.com";
    global.fetch = vi.fn(async () => ({ ok: false, status: 502, body: null }));
    const res = await call({ id: "7", endpoint: "office" });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("https://songloft.example.com");
    expect(res.code).toBe(502);
    expect(res.payload.error).toMatch(/公司 音频源暂不可用/);
    delete process.env.HOMEPAGE_SONGLOFT_URL_REMOTE;
  });

  it("选中未配置的 office 端点时返回 503 且不请求上游", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL = "http://local.test:58091";
    process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
    process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
    global.fetch = vi.fn();
    const res = await call({ id: "7", endpoint: "office" });
    expect(res.code).toBe(503);
    expect(res.payload.error).toMatch(/HOMEPAGE_SONGLOFT_URL_REMOTE/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
