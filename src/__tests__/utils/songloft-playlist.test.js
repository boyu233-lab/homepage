import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __makeOpaqueIdForTest,
  __resetStoresForTest,
  getStoredPlaylist,
  getStoredPlaylistTracks,
  getStoredSong,
  normalizePlaylistSearch,
  searchPlaylistsOnline,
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

function albumSong(name, albumId, musicId) {
  return {
    name,
    singer: "周杰伦",
    album: "范特西2",
    albumId,
    duration: 200,
    source: "wy",
    musicId,
    songmid: musicId,
    img: "https://img.example.com/c.jpg",
  };
}

describe("utils/songloft/online 歌单聚合", () => {
  beforeEach(() => {
    __resetStoresForTest();
    global.fetch = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("按专辑聚合多页结果，单曲不单独成歌单", () => {
    const responses = [
      { code: 0, data: { list: [albumSong("歌1", "100", "m1"), albumSong("歌2", "100", "m2"), albumSong("孤曲", "999", "m9")] } },
      { code: 0, data: { list: [albumSong("歌3", "100", "m3")] } },
    ];
    const result = normalizePlaylistSearch(responses, {
      endpointKey: "home",
      query: "范特西",
      limit: 10,
      platforms: ["wy"],
    });
    expect(result.source).toBe("songloft-playlists");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ name: "范特西2", trackCount: 3 });
    expect(result.items[0].tracks).toHaveLength(3);
    expect(result.items[0].tracks[0].id).toMatch(/^[a-f0-9]{24}$/);
    // 每首曲目都能被音频 API 取到 songInfo
    expect(getStoredSong(result.items[0].tracks[0].id, "home")?.songInfo.musicId).toBe("m1");
  });

  it("去重：同一首歌在多页重复只计一次", () => {
    const responses = [
      { code: 0, data: { list: [albumSong("歌1", "100", "m1"), albumSong("歌2", "100", "m2")] } },
      { code: 0, data: { list: [albumSong("歌1", "100", "m1")] } },
    ];
    const result = normalizePlaylistSearch(responses, {
      endpointKey: "home", query: "x", limit: 10, platforms: ["wy"],
    });
    expect(result.items[0].trackCount).toBe(2);
    expect(result.items[0].tracks).toHaveLength(2);
  });

  it("歌单按曲目数降序排列，签发 playlistId 并支持展开/端点隔离", async () => {
    global.fetch
      .mockResolvedValueOnce(okResponse({ access_token: "jwt", expires_in: 3600 }))
      // 6 次搜索（1 平台 × 3 页）依次返回：专辑A 3 首、专辑B 2 首、其余空
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [albumSong("a1", "A", "a1"), albumSong("a2", "A", "a2"), albumSong("a3", "A", "a3")] } }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [albumSong("b1", "B", "b1"), albumSong("b2", "B", "b2")] } }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [] } }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [] } }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [] } }))
      .mockResolvedValueOnce(okResponse({ code: 0, data: { list: [] } }));

    const result = await searchPlaylistsOnline(endpoint, { query: "范特西", limit: 10, platforms: ["wy"] });
    expect(result.items[0].name).toBe("范特西2");
    expect(result.items[0].trackCount).toBe(3);
    expect(result.playlistId).toMatch(/^pl[a-f0-9]{22}$/);
    expect(getStoredPlaylist(result.playlistId, "home")).toHaveLength(result.items.length);
    expect(getStoredPlaylist(result.playlistId, "office")).toBeNull();
    const tracks = getStoredPlaylistTracks(result.playlistId, 0, "home");
    expect(tracks).toHaveLength(3);
    expect(__makeOpaqueIdForTest()).toMatch(/^[a-f0-9]{24}$/);
  });
});
