import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOptionsMock, loggerMock, searchPlaylistsOnlineMock, getStoredPlaylistTracksMock } = vi.hoisted(() => ({
  getOptionsMock: vi.fn(async () => ({})),
  loggerMock: { error: vi.fn() },
  searchPlaylistsOnlineMock: vi.fn(),
  getStoredPlaylistTracksMock: vi.fn(),
}));

vi.mock("utils/auth", () => ({ withAuth: (handler) => handler }));
vi.mock("utils/config/widget-helpers", () => ({ getPrivateWidgetOptions: getOptionsMock }));
vi.mock("utils/logger", () => ({ default: () => loggerMock }));
vi.mock("utils/songloft/online", () => ({
  searchOnline: vi.fn(),
  searchPlaylistsOnline: searchPlaylistsOnlineMock,
  getStoredPlaylistTracks: getStoredPlaylistTracksMock,
}));

function makeRes() {
  return {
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

const PLAYLIST_PAYLOAD = {
  source: "songloft-playlists",
  query: "范特西",
  platforms: ["wy"],
  total: 1,
  playlistId: `pl${"a".repeat(22)}`,
  items: [
    {
      name: "范特西2",
      artist: "周杰伦",
      cover: "https://img.example.com/cover.jpg",
      platform: "wy",
      trackCount: 11,
      index: 0,
    },
  ],
  updatedAt: "2026-11-29T00:00:00.000Z",
};

const TRACKS = [
  { id: "b".repeat(24), title: "歌1", artist: "周杰伦", platform: "wy", rank: 1 },
  { id: "c".repeat(24), title: "歌2", artist: "周杰伦", platform: "wy", rank: 2 },
];

describe("pages/api/widgets/songloft_music 歌单模式", () => {
  beforeEach(() => {
    process.env.HOMEPAGE_SONGLOFT_URL = "http://songloft.test:58091";
    process.env.HOMEPAGE_SONGLOFT_USER = "homepage";
    process.env.HOMEPAGE_SONGLOFT_PASSWORD = "a-strong-password";
    delete process.env.HOMEPAGE_SONGLOFT_URL_REMOTE;
    getOptionsMock.mockReset();
    getOptionsMock.mockResolvedValue({});
    loggerMock.error.mockReset();
    searchPlaylistsOnlineMock.mockReset();
    searchPlaylistsOnlineMock.mockResolvedValue({ ...PLAYLIST_PAYLOAD });
    getStoredPlaylistTracksMock.mockReset();
    getStoredPlaylistTracksMock.mockReturnValue(TRACKS);
    global.fetch = vi.fn();
  });

  it("kind=playlist 走歌单搜索，返回歌单卡片与 playlistId", async () => {
    const res = await call({ q: "范特西", kind: "playlist", limit: "8", endpoint: "home", mode: "online" });
    expect(res.code).toBe(200);
    expect(res.payload.source).toBe("songloft-playlists");
    expect(res.payload.playlistId).toBe(`pl${"a".repeat(22)}`);
    expect(res.payload.items[0].trackCount).toBe(11);
    expect(res.payload.endpoint.kind).toBe("playlist");
    expect(searchPlaylistsOnlineMock).toHaveBeenCalledTimes(1);
    expect(searchPlaylistsOnlineMock.mock.calls[0][1]).toMatchObject({ query: "范特西", limit: 8 });
  });

  it("歌单缓存与歌曲缓存隔离（同一关键词互不污染）", async () => {
    await call({ q: "范特西", kind: "playlist", limit: "8" });
    await call({ q: "范特西", kind: "playlist", limit: "8" });
    expect(searchPlaylistsOnlineMock).toHaveBeenCalledTimes(1);
  });

  it("kind=playlist_tracks 按 playlistId+index 展开曲目", async () => {
    const res = await call({
      kind: "playlist_tracks",
      playlistId: `pl${"a".repeat(22)}`,
      trackIndex: "0",
      endpoint: "home",
    });
    expect(res.code).toBe(200);
    expect(res.payload.items).toHaveLength(2);
    expect(res.payload.total).toBe(2);
    expect(getStoredPlaylistTracksMock).toHaveBeenCalledWith(`pl${"a".repeat(22)}`, "0", "home");
  });

  it("歌单过期返回明确提示，不抛异常", async () => {
    getStoredPlaylistTracksMock.mockReturnValue(null);
    const res = await call({
      kind: "playlist_tracks",
      playlistId: `pl${"a".repeat(22)}`,
      trackIndex: "0",
      endpoint: "home",
    });
    expect(res.code).toBe(200);
    expect(res.payload.items).toEqual([]);
    expect(res.payload.error).toContain("过期");
  });

  it("kind 非法值回退为 song", async () => {
    const res = await call({ q: "", kind: "bogus" });
    expect(res.code).toBe(200);
    expect(res.payload.endpoint.kind).toBe("song");
  });
});
