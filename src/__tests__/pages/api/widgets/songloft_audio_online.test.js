import { Writable } from "node:stream";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { getStoredSongMock, resolveOnlineUrlMock } = vi.hoisted(() => ({
  getStoredSongMock: vi.fn(),
  resolveOnlineUrlMock: vi.fn(),
}));

vi.mock("utils/auth", () => ({ withAuth: (handler) => handler }));
vi.mock("utils/rate-limit", () => ({ withPublicWidgetGuard: (handler) => handler }));
vi.mock("utils/logger", () => ({ default: () => ({ error: vi.fn() }) }));
vi.mock("utils/songloft/online", () => ({
  getStoredSong: getStoredSongMock,
  resolveOnlineUrl: resolveOnlineUrlMock,
}));

const OPQUE_ID = "a".repeat(24);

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

function audioUpstream() {
  const stream = new ReadableStream({ start(controller) { controller.close(); } });
  return {
    ok: true,
    status: 206,
    body: stream,
    headers: new Headers({ "content-type": "audio/mpeg", "content-range": "bytes 0-1023/4096", "accept-ranges": "bytes" }),
  };
}

describe("pages/api/widgets/songloft_audio 在线音源代理", () => {
  beforeEach(() => {
    process.env.HOMEPAGE_SONGLOFT_URL = "http://songloft.test:58091";
    process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
    process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
    delete process.env.HOMEPAGE_SONGLOFT_URL_REMOTE;
    getStoredSongMock.mockReset();
    resolveOnlineUrlMock.mockReset();
    getStoredSongMock.mockImplementation((id, key) =>
      id === OPQUE_ID && key === "home" ? { platform: "kw", songInfo: { name: "晴天" } } : null,
    );
    resolveOnlineUrlMock.mockResolvedValue("https://car-er.kuwo.cn/track.mp3");
    global.fetch = vi.fn(async () => audioUpstream());
  });

  it("opaque id 走在线直链代理，不请求 Subsonic stream", async () => {
    const res = await call({ id: OPQUE_ID }, { method: "GET", headers: { range: "bytes=0-1023" }, query: { id: OPQUE_ID } });
    expect(getStoredSongMock).toHaveBeenCalledWith(OPQUE_ID, "home");
    expect(resolveOnlineUrlMock).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const url = String(global.fetch.mock.calls[0][0]);
    expect(url).toBe("https://car-er.kuwo.cn/track.mp3");
    expect(url).not.toContain("subsonic");
    expect(res.statusCode).toBe(206);
    expect(res.headers["content-range"]).toBe("bytes 0-1023/4096");
  });

  it("Range 与 CDN Referer 透传给上游", async () => {
    await call({ id: OPQUE_ID }, { method: "GET", headers: { range: "bytes=0-1023" }, query: { id: OPQUE_ID } });
    const init = global.fetch.mock.calls[0][1];
    expect(init.headers.Range).toBe("bytes=0-1023");
    expect(init.headers.Referer).toBe("https://www.kuwo.cn/");
  });

  it("未登记的 opaque id 返回 400，不发起外部请求", async () => {
    const res = await call({ id: "b".repeat(24) });
    expect(res.code).toBe(400);
    expect(res.payload.error).toMatch(/invalid song id/);
    expect(resolveOnlineUrlMock).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("直链解析失败时返回 502 且不访问上游", async () => {
    resolveOnlineUrlMock.mockResolvedValue("");
    const res = await call({ id: OPQUE_ID });
    expect(res.code).toBe(502);
    expect(res.payload.error).toMatch(/直链不可用/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("HEAD 请求保留上游状态码但不转发响应体", async () => {
    const res = await call({ id: OPQUE_ID }, { method: "HEAD", headers: {}, query: { id: OPQUE_ID } });
    expect(res.statusCode).toBe(206);
    expect(res.headers["Content-Type"]).toBe("audio/mpeg");
  });
});
