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
    const name = cleanText(entry?.name ?? entry?.title, 120);
    if (!platform || !name) continue;
    const dedupeKey = `${platform}\u0000${name}\u0000${cleanText(entry?.singer ?? entry?.artist, 60)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    // 只保留播放必需的字段，避免把整个上游对象透传给前端。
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
    if (!songInfo.musicId) continue;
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
}

export function __makeOpaqueIdForTest() {
  return randomBytes(12).toString("hex");
}
