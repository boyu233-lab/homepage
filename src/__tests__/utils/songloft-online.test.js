import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __resetStoresForTest,
  getStoredSong,
  normalizeOnlineSearch,
  resolveOnlineUrl,
  searchOnline,
} from "utils/songloft/online";

const endpoint = {
  key: "home",
  label: "家",
  baseUrl: "http://songloft.test:58091",
  rootPath: "",
  username: "homepage",
  password: "a-strong-password",
};

function okResponse(body) {
  return { ok: true, status: 200, json: async () => body, text: async () => "" };
}

function onlineSong(overrides = {}) {
  return {
    name: "晴天",
    singer: "周杰伦",
    album: "叶惠美",
    albumId: "1293",
    duration: 269,
    source: "kw",
    musicId: "228908",
    songmid: "228908",
    img: "https://img4.kuwo.cn/cover.jpg",
    ...overrides,
  };
}

describe("utils/songloft/online", () => {
  beforeEach(() => {
    __resetStoresForTest();
    global.fetch = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("归一化在线搜索结果并签发 opaque id，不暴露上游原始字段", () => {
    const payload = { code: 0, data: { list: [onlineSong(), onlineSong()] } };
    const result = normalizeOnlineSearch(payload, {
      endpointKey: "home",
      query: "晴天",
      limit: 10,
      platforms: ["kw"],
    });
    expect(result.source).toBe("songloft-online");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ title: "晴天", artist: "周杰伦", platform: "kw" });
    expect(result.items[0].id).toMatch(/^[a-f0-9]{24}$/);
    expect(result.items[0]).not.toHaveProperty("musicId");
    expect(getStoredSong(result.items[0].id, "home")?.songInfo.musicId).toBe("228908");
  });

  it("opaque id 不允许跨端点使用", () => {
    const result = normalizeOnlineSearch({ code: 0, data: { list: [onlineSong()] } }, {
      endpointKey: "home",
      query: "晴天",
      limit: 10,
      platforms: ["kw"],
    });
    expect(getStoredSong(result.items[0].id, "office")).toBeNull();
  });

  it("登录拿 token 后带 Bearer 搜索，端到端返回归一化结果", async () => {
    global.fetch
      .mockResolvedValueOnce(okResponse({ access_token: "jwt-token", expires_in: 3600 }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [onlineSong()] } }));

    const result = await searchOnline(endpoint, { query: "晴天", limit: 10, platforms: ["kw"] });
    expect(result.items[0].title).toBe("晴天");
    expect(String(global.fetch.mock.calls[0][0])).toContain("/api/v1/auth/login");
    expect(String(global.fetch.mock.calls[1][0])).toContain("/api/v1/jsplugin/lxmusic/api/search");
    expect(global.fetch.mock.calls[1][1].headers.Authorization).toBe("Bearer jwt-token");
    const body = JSON.parse(global.fetch.mock.calls[1][1].body);
    expect(body).toMatchObject({ keyword: "晴天", source_id: "kw", type: "song" });
  });

  it("token 在有效期内复用，不重复登录", async () => {
    global.fetch
      .mockResolvedValueOnce(okResponse({ access_token: "jwt-token", expires_in: 3600 }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [onlineSong()] } }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [onlineSong()] } }));
    await searchOnline(endpoint, { query: "a", limit: 10, platforms: ["kw"] });
    await searchOnline(endpoint, { query: "b", limit: 10, platforms: ["kw"] });
    expect(global.fetch.mock.calls.filter((call) => String(call[0]).includes("/auth/login"))).toHaveLength(1);
  });

  it("多平台并发搜索只登录一次（in-flight 去重，避免限流）", async () => {
    global.fetch.mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/auth/login")) {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return okResponse({ access_token: "jwt", expires_in: 3600 });
      }
      return okResponse({ code: 0, data: { list: [onlineSong()] } });
    });
    await searchOnline(endpoint, { query: "晴天", limit: 5, platforms: ["kw", "wy", "tx", "kg", "mg"] });
    const logins = global.fetch.mock.calls.filter((call) => String(call[0]).includes("/auth/login"));
    expect(logins).toHaveLength(1);
  });

  it("播放直链只接受 http/https，拒绝 javascript 等危险协议", async () => {
    global.fetch.mockResolvedValueOnce(okResponse({ access_token: "jwt" })).mockResolvedValueOnce(
      okResponse({ url: "javascript:alert(1)" }),
    );
    const stored = { platform: "kw", songInfo: onlineSong() };
    await expect(resolveOnlineUrl(endpoint, stored)).resolves.toBe("");
  });

  it("播放直链请求带重建的 source_data，只含 platform/quality/songInfo", async () => {
    global.fetch
      .mockResolvedValueOnce(okResponse({ access_token: "jwt" }))
      .mockResolvedValueOnce(okResponse({ url: "https://cdn.example.com/a.mp3" }));
    const stored = { platform: "kw", songInfo: onlineSong() };
    const url = await resolveOnlineUrl(endpoint, stored, { quality: "320k" });
    expect(url).toBe("https://cdn.example.com/a.mp3");
    const body = JSON.parse(global.fetch.mock.calls[1][1].body);
    expect(Object.keys(body.source_data).sort()).toEqual(["platform", "quality", "songInfo"]);
    expect(body.source_data.quality).toBe("320k");
  });
});
