import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOptionsMock, loggerMock, searchOnlineMock, searchPlaylistsOnlineMock, getStoredPlaylistTracksMock } = vi.hoisted(() => ({
  getOptionsMock: vi.fn(async () => ({})),
  loggerMock: { error: vi.fn() },
  searchOnlineMock: vi.fn(),
  searchPlaylistsOnlineMock: vi.fn(),
  getStoredPlaylistTracksMock: vi.fn(),
}));

vi.mock("utils/auth", () => ({ withAuth: (handler) => handler }));
vi.mock("utils/config/widget-helpers", () => ({ getPrivateWidgetOptions: getOptionsMock }));
vi.mock("utils/logger", () => ({ default: () => loggerMock }));
vi.mock("utils/songloft/online", () => ({
  searchOnline: searchOnlineMock,
  searchPlaylistsOnline: searchPlaylistsOnlineMock,
  getStoredPlaylistTracks: getStoredPlaylistTracksMock,
}));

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

const ONLINE_PAYLOAD = {
  source: "songloft-online",
  query: "晴天",
  platforms: ["kw"],
  total: 1,
  items: [{ id: "a".repeat(24), title: "晴天", artist: "周杰伦", album: "叶惠美", platform: "kw", rank: 1 }],
  updatedAt: "2026-11-29T00:00:00.000Z",
};

describe("pages/api/widgets/songloft_music 在线音源模式", () => {
  beforeEach(() => {
    process.env.HOMEPAGE_SONGLOFT_URL = "http://songloft.test:58091";
    process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
    process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
    delete process.env.HOMEPAGE_SONGLOFT_URL_REMOTE;
    getOptionsMock.mockReset();
    getOptionsMock.mockResolvedValue({});
    loggerMock.error.mockReset();
    searchOnlineMock.mockReset();
    searchOnlineMock.mockResolvedValue({ ...ONLINE_PAYLOAD });
    global.fetch = vi.fn();
  });

  it("mode=online 时调用在线搜索，不请求 Subsonic search3", async () => {
    const res = await call({ q: "晴天", mode: "online", limit: "5" });
    expect(res.code).toBe(200);
    expect(res.payload.items[0].title).toBe("晴天");
    expect(res.payload.source).toBe("songloft-online");
    expect(res.payload.endpoint.mode).toBe("online");
    expect(searchOnlineMock).toHaveBeenCalledTimes(1);
    expect(searchOnlineMock.mock.calls[0][1]).toMatchObject({ query: "晴天", limit: 5 });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("mode=online 支持指定平台列表", async () => {
    await call({ q: "晴天", mode: "online", platforms: "kw,wy" });
    expect(searchOnlineMock.mock.calls[0][1].platforms).toBe("kw,wy");
  });

  it("在线搜索失败时返回 200 与在线专属提示", async () => {
    searchOnlineMock.mockRejectedValueOnce(new Error("音源未导入"));
    const res = await call({ q: `失败-${Date.now()}`, mode: "online" });
    expect(res.code).toBe(200);
    expect(res.payload.error).toMatch(/在线音源暂不可用/);
    expect(loggerMock.error).toHaveBeenCalled();
  });

  it("缺省 mode 仍走本地 Subsonic（向后兼容）", async () => {
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        "subsonic-response": { status: "ok", searchResult3: { song: [{ id: "7", title: "本地歌", artist: "歌手" }] } },
      }),
    }));
    const res = await call({ q: "晴天" });
    expect(res.payload.items[0].title).toBe("本地歌");
    expect(searchOnlineMock).not.toHaveBeenCalled();
    expect(String(global.fetch.mock.calls[0][0])).toContain("search3.view");
  });
});
