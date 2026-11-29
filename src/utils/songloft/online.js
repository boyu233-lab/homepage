// Songloft 在线音源（洛雪插件 lxmusic）接入。
//
// 与 Subsonic 本地曲库不同，这条链路直接复用 Songloft 网页搜索框使用的洛雪音源插件：
//   POST /api/v1/auth/login                       -> access_token（用 HOMEPAGE_SONGLOFT_USER/PASSWORD）
//   POST /api/v1/jsplugin/lxmusic/api/search      -> 在线曲库搜索（网易云/酷狗/酷我/QQ/咪咕…）
//   POST /api/v1/jsplugin/lxmusic/api/music/url   -> 在线播放直链
// 首页不直连第三方音源 CDN，播放直链由同源 audio API 代理（Range/206）。
//
// 安全约束：
// - 凭据只在服务端 env，不进前端；token 服务端内存缓存，不落盘、不下发。
// - 播放只接受本模块签发的 opaque id，绝不接收前端传来的任意 URL（防 SSRF）。
// - source_data 只从服务端搜索结果重建，不信任前端回传的字段。

import { createHash, randomBytes } from "node:crypto";

const LOGIN_PATH = "/api/v1/auth/login";
const LXMUSIC_BASE = "/api/v1/jsplugin/lxmusic/api";
const DEFAULT_PLATFORMS = ["wy", "tx", "kw", "kg", "mg"];
const PLATFORM_SET = new Set(DEFAULT_PLATFORMS);
const FETCH_TIMEOUT_MS = 12000;
const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;
const SONG_STORE_LIMIT = 200;
const SONG_TTL_MS = 30 * 60 * 1000;

// token 缓存：key = baseUrl + 用户名；不同端点/账号互不串用。
const tokenCache = new Map();
// 登录中的 in-flight Promise：并发搜多平台时只发一次登录，避免触发 Songloft 限流。
const loginInflight = new Map();
// 播放临时存储：opaqueId -> { endpointKey, platform, songInfo, expiresAt }。
// 只在搜索成功后写入，音频 API 凭 id 取出，前端无法伪造第三方 URL。
const songStore = new Map();
// 歌单临时存储：playlistId -> { endpointKey, playlists:[...], expiresAt }。
// 歌单搜索按专辑聚合，每首曲目已单独登记 songStore；这里只存专辑分组的展示结构。
const playlistStore = new Map();

function apiBase(endpoint) {
  return `${endpoint.baseUrl}${endpoint.rootPath ?? ""}`;
}

function trimSongStore(now = Date.now()) {
  for (const [id, entry] of songStore) {
    if (entry.expiresAt <= now) songStore.delete(id);
  }
  while (songStore.size > SONG_STORE_LIMIT) {
    songStore.delete(songStore.keys().next().value);
  }
  for (const [id, entry] of playlistStore) {
    if (entry.expiresAt <= now) playlistStore.delete(id);
  }
  while (playlistStore.size > 40) {
    playlistStore.delete(playlistStore.keys().next().value);
  }
}

function storeSong(endpointKey, platform, songInfo) {
  const id = createHash("sha1")
    .update(`${endpointKey}\u0000${platform}\u0000${songInfo?.musicId ?? songInfo?.songmid ?? ""}\u0000${songInfo?.name ?? ""}`)
    .digest("hex")
    .slice(0, 24);
  songStore.set(id, {
    endpointKey,
    platform,
    songInfo,
    expiresAt: Date.now() + SONG_TTL_MS,
  });
  trimSongStore();
  return id;
}

export function getStoredSong(id, endpointKey) {
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) return null;
  const entry = songStore.get(id);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  if (endpointKey && entry.endpointKey !== endpointKey) return null;
  return entry;
}

function doLogin(endpoint, cacheKey) {
  const pending = (async () => {
    const response = await fetch(`${apiBase(endpoint)}${LOGIN_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: endpoint.username, password: endpoint.password }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Songloft 登录失败：HTTP ${response.status}`);
    const payload = await response.json();
    const token = payload?.access_token;
    if (typeof token !== "string" || !token) throw new Error("Songloft 登录未返回 access_token");
    const expiresIn = Number(payload?.expires_in) || 3600;
    tokenCache.set(cacheKey, {
      token,
      expiresAt: Date.now() + Math.max(60, expiresIn) * 1000,
    });
    return token;
  })();
  loginInflight.set(cacheKey, pending);
  // 无论成功失败都要清 in-flight，失败后允许重试。
  pending.finally(() => {
    if (loginInflight.get(cacheKey) === pending) loginInflight.delete(cacheKey);
  });
  return pending;
}

async function getAccessToken(endpoint) {
  const cacheKey = `${apiBase(endpoint)}\u0000${endpoint.username}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now() + TOKEN_REFRESH_MARGIN_MS) return hit.token;
  const pending = loginInflight.get(cacheKey);
  if (pending) return pending;
  return doLogin(endpoint, cacheKey);
}

async function lxPost(endpoint, path, body) {
  const token = await getAccessToken(endpoint);
  const response = await fetch(`${apiBase(endpoint)}${LXMUSIC_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`洛雪音源接口 HTTP ${response.status}${detail ? `：${detail.slice(0, 120)}` : ""}`);
  }
  return response.json();
}

function normalizePlatforms(value) {
  const list = Array.isArray(value) ? value : String(value ?? "").split(",");
  const platforms = [...new Set(list.map((p) => String(p).trim().toLowerCase()).filter((p) => PLATFORM_SET.has(p)))];
  return platforms.length ? platforms : DEFAULT_PLATFORMS;
}

function cleanText(value, max = 80) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ").slice(0, max);
}

// 把上游洛雪搜索项转成最小歌曲信息（只保留播放必需字段），供歌曲/歌单两条路径共用。
function toSongInfo(entry, platform) {
  const name = cleanText(entry?.name ?? entry?.title, 120);
  if (!platform || !name) return null;
  const songInfo = {
    name,
    singer: cleanText(entry?.singer ?? entry?.artist, 80) || "未知歌手",
    album: cleanText(entry?.album, 80) || "未知专辑",
    albumId: String(entry?.albumId ?? ""),
    duration: Number(entry?.duration) || 0,
    source: platform,
    musicId: String(entry?.musicId ?? entry?.songmid ?? ""),
    songmid: String(entry?.songmid ?? entry?.musicId ?? ""),
    img: typeof entry?.img === "string" && /^https?:\/\//.test(entry.img) ? entry.img.slice(0, 300) : "",
  };
  return songInfo.musicId ? songInfo : null;
}

// 把洛雪搜索项归一化成前端统一的歌曲结构，并登记 opaque id 供后续播放。
export function normalizeOnlineSearch(payload, { endpointKey, query, limit, platforms }) {
  const rawList = payload?.data?.list;
  if (!Array.isArray(rawList)) {
    if (payload?.code && payload.code !== 0) throw new Error(payload?.msg || "洛雪音源搜索失败");
    throw new Error("洛雪音源响应格式异常");
  }
  const seen = new Set();
  const items = [];
  for (const entry of rawList) {
    const platform = PLATFORM_SET.has(String(entry?.source ?? "")) ? String(entry.source) : "";
    const songInfo = toSongInfo(entry, platform);
    if (!songInfo) continue;
    const dedupeKey = `${platform}\u0000${songInfo.name}\u0000${songInfo.singer}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const id = storeSong(endpointKey, platform, songInfo);
    items.push({
      id,
      title: songInfo.name,
      artist: songInfo.singer,
      album: songInfo.album,
      duration: songInfo.duration,
      cover: songInfo.img,
      platform,
      rank: items.length + 1,
    });
    if (items.length >= limit) break;
  }
  return {
    source: "songloft-online",
    query,
    platforms,
    total: items.length,
    items,
    updatedAt: new Date().toISOString(),
  };
}

// 并发搜多个平台并去重合并；单个平台失败不影响其它平台。
export async function searchOnline(endpoint, { query, limit, platforms, quality }) {
  const targets = normalizePlatforms(platforms);
  const results = await Promise.allSettled(
    targets.map((platform) =>
      lxPost(endpoint, "/search", { keyword: query, source_id: platform, type: "song", page: 1 }),
    ),
  );
  const merged = { data: { list: [] }, code: 0 };
  results.forEach((result) => {
    if (result.status === "fulfilled" && Array.isArray(result.value?.data?.list)) {
      merged.data.list.push(...result.value.data.list);
    }
  });
  if (!merged.data.list.length && results.every((r) => r.status === "rejected")) {
    throw results.find((r) => r.status === "rejected")?.reason || new Error("所有平台搜索失败");
  }
  return normalizeOnlineSearch(merged, { endpointKey: endpoint.key, query, limit, platforms: targets });
}

// 歌单搜索：洛雪插件没有「歌单详情」接口，但 type=album 搜索会返回带 albumId 的歌曲。
// 按专辑聚合多页结果，形成「歌单卡片」（封面/专辑名/歌手/曲目数），点开即可连续播放该专辑曲目。
const PLAYLIST_PAGES = [1, 2, 3];
const PLAYLIST_MIN_TRACKS = 2; // 至少 2 首才算一个「歌单」，单曲不构成合集

// 生成歌单 opaque id（与歌曲 id 区分前缀，避免两类 id 混用）。
function storePlaylist(endpointKey, playlists) {
  const id = `pl${createHash("sha1")
    .update(`${endpointKey}\u0000${Date.now()}\u0000${playlists.map((p) => p.name).join("|")}`)
    .digest("hex")
    .slice(0, 22)}`;
  playlistStore.set(id, {
    endpointKey,
    playlists,
    expiresAt: Date.now() + SONG_TTL_MS,
  });
  trimSongStore();
  return id;
}

export function getStoredPlaylist(id, endpointKey) {
  if (typeof id !== "string" || !/^pl[a-f0-9]{22}$/.test(id)) return null;
  const entry = playlistStore.get(id);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  if (endpointKey && entry.endpointKey !== endpointKey) return null;
  return entry.playlists;
}

// 按歌单 id + 索引取出单个歌单的曲目（前端点开歌单卡片时用）。
export function getStoredPlaylistTracks(id, index, endpointKey) {
  const playlists = getStoredPlaylist(id, endpointKey);
  if (!playlists) return null;
  const selected = playlists[Number(index)];
  return selected?.tracks ?? null;
}

// 按 albumId 聚合不同平台/页的搜索结果，登记每首曲目并返回歌单卡片。
export function normalizePlaylistSearch(responses, { endpointKey, query, limit, platforms }) {
  const groups = new Map(); // key = platform\u0000albumId|album 名
  for (const payload of responses) {
    const rawList = payload?.data?.list;
    if (!Array.isArray(rawList)) continue;
    for (const entry of rawList) {
      const platform = PLATFORM_SET.has(String(entry?.source ?? "")) ? String(entry.source) : "";
      const songInfo = toSongInfo(entry, platform);
      if (!songInfo) continue;
      const albumKey = songInfo.albumId || songInfo.album;
      const key = `${platform}\u0000${albumKey}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          name: songInfo.album,
          artist: songInfo.singer,
          cover: songInfo.img,
          platform,
          albumKey,
          tracks: [],
          seen: new Set(),
        };
        groups.set(key, group);
      }
      const trackKey = `${songInfo.musicId}\u0000${songInfo.name}`;
      if (group.seen.has(trackKey)) continue;
      group.seen.add(trackKey);
      group.tracks.push(songInfo);
      // 封面取第一首有效图，避免空封面卡片
      if (!group.cover && songInfo.img) group.cover = songInfo.img;
    }
  }

  const playlists = [];
  for (const group of groups.values()) {
    if (group.tracks.length < PLAYLIST_MIN_TRACKS) continue;
    const tracks = group.tracks
      .slice(0, Math.max(2, Math.min(limit, 20)))
      .map((songInfo, index) => ({
        ...songInfoToItem(songInfo, group.platform, index + 1, endpointKey),
      }));
    playlists.push({
      name: group.name,
      artist: group.artist,
      cover: group.cover,
      platform: group.platform,
      trackCount: group.tracks.length,
      tracks,
    });
    if (playlists.length >= limit) break;
  }
  // 曲目多的排前面，歌单卡片更有内容
  playlists.sort((a, b) => b.trackCount - a.trackCount);
  return {
    source: "songloft-playlists",
    query,
    platforms,
    total: playlists.length,
    items: playlists,
    updatedAt: new Date().toISOString(),
  };
}

// 歌曲 item 转换（歌单曲目用），登记 opaque id 供音频 API 播放。
function songInfoToItem(songInfo, platform, rank, endpointKey) {
  return {
    id: storeSong(endpointKey, platform, songInfo),
    title: songInfo.name,
    artist: songInfo.singer,
    album: songInfo.album,
    duration: songInfo.duration,
    cover: songInfo.img,
    platform,
    rank,
  };
}

// 并发抓多平台 × 多页 type=album 搜索，按专辑聚合成歌单并签发歌单 id。
export async function searchPlaylistsOnline(endpoint, { query, limit, platforms }) {
  const targets = normalizePlatforms(platforms);
  const jobs = [];
  for (const platform of targets) {
    for (const page of PLAYLIST_PAGES) {
      jobs.push(
        lxPost(endpoint, "/search", { keyword: query, source_id: platform, type: "album", page }),
      );
    }
  }
  const results = await Promise.allSettled(jobs);
  const responses = results
    .filter((r) => r.status === "fulfilled" && Array.isArray(r.value?.data?.list))
    .map((r) => r.value);
  if (!responses.length && results.every((r) => r.status === "rejected")) {
    throw results.find((r) => r.status === "rejected")?.reason || new Error("所有平台歌单搜索失败");
  }
  const normalized = normalizePlaylistSearch(responses, {
    endpointKey: endpoint.key,
    query,
    limit,
    platforms: targets,
  });
  const playlistId = storePlaylist(endpoint.key, normalized.items);
  return { ...normalized, playlistId };
}

// 用服务端登记的 songInfo 重建 source_data，向洛雪插件换取真实 CDN 直链。
// 只接受 http/https，避免把任意协议地址交给下游代理。
export async function resolveOnlineUrl(endpoint, stored, { quality = "320k" } = {}) {
  const sourceData = {
    platform: stored.platform,
    quality: quality === "flac" || quality === "128k" ? quality : "320k",
    songInfo: stored.songInfo,
  };
  const payload = await lxPost(endpoint, "/music/url", { source_data: sourceData, quality: sourceData.quality });
  const url = typeof payload?.url === "string" ? payload.url : "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

// 供测试注入确定性 opaque id，生产路径用 sha1。
export function __resetStoresForTest() {
  tokenCache.clear();
  loginInflight.clear();
  songStore.clear();
  playlistStore.clear();
}

export function __makeOpaqueIdForTest() {
  return randomBytes(12).toString("hex");
}
