import { afterEach, describe, expect, it } from "vitest";

import {
  normalizeEndpointKey,
  normalizeQuery,
  normalizeSearch,
  selectEndpoint,
  songContentType,
  songloftConfig,
  subsonicRequestUrl,
} from "utils/songloft/subsonic";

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

function setEnv(overrides = {}) {
  const original = {};
  for (const key of ENV_KEYS) original[key] = process.env[key];
  process.env.HOMEPAGE_SONGLOFT_URL = "http://songloft.test:58091";
  process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
  process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
  for (const key of ENV_KEYS) if (key !== "HOMEPAGE_SONGLOFT_URL" && key !== "HOMEPAGE_SONGLOFT_USER" && key !== "HOMEPAGE_SONGLOFT_PASSWORD") delete process.env[key];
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

  it("端点带 home/office 键，只配主地址时兼容旧的顶层字段", () => {
    const restore = setEnv();
    const config = songloftConfig();
    expect(config.ok).toBe(true);
    expect(config.endpoints).toHaveLength(1);
    expect(config.endpoints[0]).toMatchObject({ key: "home", label: "家", baseUrl: "http://songloft.test:58091" });
    expect(config.baseUrl).toBe(config.endpoints[0].baseUrl);
    const url = new URL(subsonicRequestUrl(config, "stream", { id: "42" }));
    expect(url.origin).toBe("http://songloft.test:58091");
    restore();
  });

  it("配远程地址时生成 office 端点并支持独立凭据", () => {
    const restore = setEnv({
      HOMEPAGE_SONGLOFT_URL_REMOTE: "https://songloft.example.com/songloft/",
      HOMEPAGE_SONGLOFT_USER_REMOTE: "remote-user",
      HOMEPAGE_SONGLOFT_PASSWORD_REMOTE: "remote-pass",
    });
    const config = songloftConfig();
    expect(config.ok).toBe(true);
    expect(config.endpoints).toHaveLength(2);
    const [home, office] = config.endpoints;
    expect(office).toMatchObject({
      key: "office",
      label: "公司",
      baseUrl: "https://songloft.example.com",
      pathPrefix: "/songloft/api/v1/jsplugin/subsonic/rest",
      username: "remote-user",
      password: "remote-pass",
    });
    expect(home.username).toBe("homepage");
    expect(office.password).not.toBe(home.password);
    restore();
  });

  it("按 home/office 选择锁定单一端点，兼容旧值 local/remote", () => {
    const restore = setEnv({ HOMEPAGE_SONGLOFT_URL_REMOTE: "https://songloft.example.com" });
    const config = songloftConfig();
    expect(selectEndpoint(config, "home").endpoint.key).toBe("home");
    expect(selectEndpoint(config, "office").endpoint.key).toBe("office");
    expect(selectEndpoint(config, "remote").endpoint.key).toBe("office");
    expect(selectEndpoint(config, "local").endpoint.key).toBe("home");
    expect(selectEndpoint(config, undefined).endpoint.key).toBe("home");
    expect(selectEndpoint(config, "unknown").endpoint.key).toBe("home");
    expect(normalizeEndpointKey("OFFICE")).toBe("office");
    restore();
  });

  it("选中未配置的 office 端点时返回空 endpoint", () => {
    const restore = setEnv();
    const config = songloftConfig();
    const selected = selectEndpoint(config, "office");
    expect(selected.key).toBe("office");
    expect(selected.endpoint).toBeNull();
    restore();
  });

  it("远程凭据留空时复用主凭据，且路径前缀不重复拼接", () => {
    const restore = setEnv({
      HOMEPAGE_SONGLOFT_URL_REMOTE: "https://songloft.example.com/songloft",
      HOMEPAGE_SONGLOFT_SUBSONIC_PATH_REMOTE: "/songloft/api/v1/jsplugin/subsonic/rest/",
    });
    const config = songloftConfig();
    expect(config.endpoints[1].pathPrefix).toBe("/songloft/api/v1/jsplugin/subsonic/rest");
    expect(config.endpoints[1].username).toBe("homepage");
    expect(config.endpoints[1].password).toBe("a-strong-password");
    restore();
  });

  it("远程地址非法时给出可诊断错误且不产生端点", () => {
    const restore = setEnv({ HOMEPAGE_SONGLOFT_URL_REMOTE: "ftp://bad.example.com" });
    const config = songloftConfig();
    expect(config.ok).toBe(false);
    expect(config.errors.join(" ")).toMatch(/HOMEPAGE_SONGLOFT_URL_REMOTE 只支持 http\/https/);
    expect(config.endpoints).toHaveLength(1);
    restore();
  });
});
