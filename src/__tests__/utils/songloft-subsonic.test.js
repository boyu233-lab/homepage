import { afterEach, describe, expect, it } from "vitest";

import {
  normalizeQuery,
  normalizeSearch,
  songContentType,
  songloftConfig,
  subsonicRequestUrl,
} from "utils/songloft/subsonic";

const ENV_KEYS = [
  "HOMEPAGE_SONGLOFT_URL",
  "HOMEPAGE_SONGLOFT_USER",
  "HOMEPAGE_SONGLOFT_PASSWORD",
  "HOMEPAGE_SONGLOFT_SUBSONIC_PATH",
];

function setEnv(overrides = {}) {
  const original = {};
  for (const key of ENV_KEYS) original[key] = process.env[key];
  process.env.HOMEPAGE_SONGLOFT_URL = "http://songloft.test:58091";
  process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
  process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
  delete process.env.HOMEPAGE_SONGLOFT_SUBSONIC_PATH;
  for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
  return () => {
    for (const key of ENV_KEYS) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  };
}

describe("utils/songloft/subsonic", () => {
  afterEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
  });

  it("拒绝带凭据、查询串或非根路径的服务地址", () => {
    const restore = setEnv({ HOMEPAGE_SONGLOFT_URL: "http://user:pass@songloft.test:58091/base" });
    const config = songloftConfig();
    expect(config.ok).toBe(false);
    expect(config.errors.join(" ")).toMatch(/内嵌用户名|子路径/);
    restore();
  });

  it("接受内网根地址，并保留自定义 Subsonic 路径前缀", () => {
    const restore = setEnv({ HOMEPAGE_SONGLOFT_SUBSONIC_PATH: "/songloft/api/v1/jsplugin/subsonic/rest/" });
    const config = songloftConfig();
    expect(config.ok).toBe(true);
    expect(config.baseUrl).toBe("http://songloft.test:58091");
    expect(config.pathPrefix).toBe("/songloft/api/v1/jsplugin/subsonic/rest");
    restore();
  });

  it("生成 token/salt 认证参数，且密码不明文出现在 URL", () => {
    const restore = setEnv();
    const config = songloftConfig();
    const url = new URL(subsonicRequestUrl(config, "search3", { query: "晴天" }, { json: true }));
    expect(url.pathname).toBe("/api/v1/jsplugin/subsonic/rest/search3.view");
    expect(url.searchParams.get("u")).toBe("homepage");
    expect(url.searchParams.get("t")).toMatch(/^[a-f0-9]{32}$/);
    expect(url.searchParams.get("s")).toMatch(/^[a-f0-9]{16}$/);
    expect(url.searchParams.get("f")).toBe("json");
    expect(url.searchParams.get("p")).toBeNull();
    expect(url.toString()).not.toContain("a-strong-password");
    restore();
  });

  it("把 search3 结果归一化为纯音频列表并记住 content-type", () => {
    const payload = {
      "subsonic-response": {
        status: "ok",
        searchResult3: {
          song: [
            {
              id: "42",
              title: "<em>晴天</em> &amp; 朋友",
              artist: "周杰伦",
              album: "叶惠美",
              duration: 269,
              size: 8123456,
              contentType: "audio/mpeg",
              path: "周杰伦/晴天.mp3",
            },
            { id: "42", title: "重复项" },
            { id: "", title: "无 id" },
          ],
        },
      },
    };
    const result = normalizeSearch(payload, { query: "晴天", limit: 10 });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: "42",
      title: "晴天 & 朋友",
      artist: "周杰伦",
      album: "叶惠美",
      duration: 269,
      contentType: "audio/mpeg",
      rank: 1,
    });
    expect(songContentType("42")).toBe("audio/mpeg");
    expect(normalizeQuery("  a   b  ")).toBe("a b");
  });

  it("上游错误时抛出可诊断异常", () => {
    expect(() => normalizeSearch({ "subsonic-response": { status: "failed", error: { message: "bad auth" } } }, { query: "x", limit: 10 })).toThrow(/bad auth/);
  });
});
