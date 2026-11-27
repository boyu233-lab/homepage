import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOptionsMock, loggerMock } = vi.hoisted(() => ({
  getOptionsMock: vi.fn(async () => ({})),
  loggerMock: { error: vi.fn() },
}));

vi.mock("utils/auth", () => ({ withAuth: (handler) => handler }));
vi.mock("utils/config/widget-helpers", () => ({ getPrivateWidgetOptions: getOptionsMock }));
vi.mock("utils/logger", () => ({ default: () => loggerMock }));

const ENV_KEYS = [
  "HOMEPAGE_SONGLOFT_URL",
  "HOMEPAGE_SONGLOFT_URL_REMOTE",
  "HOMEPAGE_SONGLOFT_USER",
  "HOMEPAGE_SONGLOFT_PASSWORD",
  "HOMEPAGE_SONGLOFT_USER_REMOTE",
  "HOMEPAGE_SONGLOFT_PASSWORD_REMOTE",
  "HOMEPAGE_SONGLOFT_SUBSONIC_PATH",
  "HOMEPAGE_SONGLOFT_SUBSONIC_PATH_REMOTE",
];

function makeRes() {
  return {
    payload: null,
    setHeader: vi.fn(),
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

async function call(query) {
  const handler = (await import("pages/api/widgets/songloft_music")).default;
  const res = makeRes();
  await handler({ query }, res);
  return res;
}

function setEnv() {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.HOMEPAGE_SONGLOFT_URL = "http://songloft.test:58091";
  process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
  process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
}

function subsonicResponse(songs) {
  return {
    "subsonic-response": {
      status: "ok",
      searchResult3: { song: songs },
    },
  };
}

describe("pages/api/widgets/songloft_music", () => {
  beforeEach(() => {
    setEnv();
    getOptionsMock.mockReset();
    getOptionsMock.mockResolvedValue({});
    loggerMock.error.mockReset();
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () =>
        subsonicResponse([{ id: "7", title: "晴天", artist: "周杰伦", album: "叶惠美", duration: 269 }]),
    }));
  });

  it("没有关键词时不请求上游", async () => {
    const res = await call({ index: "0" });
    expect(res.code).toBe(200);
    expect(res.payload).toMatchObject({ query: "", items: [], configured: true });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("未配置凭据时返回明确的错误提示", async () => {
    delete process.env.HOMEPAGE_SONGLOFT_PASSWORD;
    const res = await call({ q: "晴天" });
    expect(res.payload.configured).toBe(false);
    expect(res.payload.error).toMatch(/HOMEPAGE_SONGLOFT_PASSWORD/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("通过 Subsonic search3 返回可播放的纯音频列表", async () => {
    const res = await call({ index: "3", q: "晴天", limit: "5" });
    expect(res.code).toBe(200);
    expect(getOptionsMock).toHaveBeenCalledWith("songloft_music", "3");
    expect(res.payload.configured).toBe(true);
    expect(res.payload.items).toHaveLength(1);
    expect(res.payload.items[0]).toMatchObject({ id: "7", title: "晴天", artist: "周杰伦" });
    const url = String(global.fetch.mock.calls[0][0]);
    expect(url).toContain("/api/v1/jsplugin/subsonic/rest/search3.view?");
    expect(url).toContain("query=%E6%99%B4%E5%A4%A9");
    expect(url).toContain("songCount=5");
  });

  it("上游失败时返回 200 和降级提示，不抛异常", async () => {
    global.fetch = vi.fn(async () => ({ ok: false, status: 502, json: async () => ({}) }));
    const res = await call({ q: `失败-${Date.now()}` });
    expect(res.code).toBe(200);
    expect(res.payload.error).toMatch(/搜索暂不可用/);
    expect(loggerMock.error).toHaveBeenCalled();
  });

  it("选择 office 时只请求公司端点，回传端点信息", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL_REMOTE = "https://songloft.example.com";
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => subsonicResponse([{ id: "9", title: "公司歌", artist: "公司歌手" }]),
    }));
    const res = await call({ q: `公司-${Date.now()}`, endpoint: "office" });
    expect(res.payload.configured).toBe(true);
    expect(res.payload.items[0].title).toBe("公司歌");
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("https://songloft.example.com/api/v1/jsplugin/subsonic/rest/search3.view");
    expect(res.payload.endpoint).toMatchObject({ key: "office", label: "公司" });
    expect(res.payload.endpoint.available).toEqual([
      { key: "home", label: "家" },
      { key: "office", label: "公司" },
    ]);
  });

  it("默认（home）只请求家里端点，不碰公司端点", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL_REMOTE = "https://songloft.example.com";
    const res = await call({ q: `家里-${Date.now()}` });
    expect(res.payload.items).toHaveLength(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("http://songloft.test:58091");
    expect(res.payload.endpoint.key).toBe("home");
  });

  it("选中端点失败时不切换到另一个 NAS，只返回降级提示", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL_REMOTE = "https://songloft.example.com";
    global.fetch = vi.fn(async () => ({ ok: false, status: 502, json: async () => ({}) }));
    const res = await call({ q: `失败-${Date.now()}`, endpoint: "office" });
    expect(res.code).toBe(200);
    expect(res.payload.error).toMatch(/公司 Songloft 搜索暂不可用/);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("https://songloft.example.com");
  });

  it("选中未配置的 office 端点时返回明确提示且不请求上游", async () => {
    const res = await call({ q: `未配置-${Date.now()}`, endpoint: "office" });
    expect(res.code).toBe(200);
    expect(res.payload.configured).toBe(true);
    expect(res.payload.error).toMatch(/HOMEPAGE_SONGLOFT_URL_REMOTE/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("同一关键词按端点隔离缓存，家与公司各请求一次", async () => {
    process.env.HOMEPAGE_SONGLOFT_URL_REMOTE = "https://songloft.example.com";
    const keyword = `隔离-${Date.now()}`;
    await call({ q: keyword, endpoint: "home" });
    await call({ q: keyword, endpoint: "office" });
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(String(global.fetch.mock.calls[0][0])).toContain("http://songloft.test:58091");
    expect(String(global.fetch.mock.calls[1][0])).toContain("https://songloft.example.com");
  });
});
