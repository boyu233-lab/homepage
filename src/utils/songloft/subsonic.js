import { createHash, randomBytes } from "node:crypto";

// Songloft 的 Subsonic 能力由官方 subsonic 插件提供，服务端模式路径是
// /api/v1/jsplugin/subsonic/rest（README 明确 Server Path 填写到 /rest）。
// 这里只做只读搜索与流媒体代理；凭据只存在于服务端环境变量，不进入前端。
const DEFAULT_SUBSONIC_PATH = "/api/v1/jsplugin/subsonic/rest";
const META_CACHE_LIMIT = 500;

const songMetaCache = new Map();

function trimCache() {
  while (songMetaCache.size > META_CACHE_LIMIT) {
    songMetaCache.delete(songMetaCache.keys().next().value);
  }
}

export function rememberSongMeta(song) {
  const id = String(song?.id ?? "");
  if (!id) return;
  songMetaCache.set(id, {
    contentType: typeof song.contentType === "string" ? song.contentType : "",
    duration: Number(song.duration) || 0,
  });
  trimCache();
}

export function songContentType(id) {
  return songMetaCache.get(String(id ?? ""))?.contentType || "";
}

export function songloftConfig() {
  const errors = [];
  const rawBase = String(process.env.HOMEPAGE_SONGLOFT_URL ?? "").trim();
  const username = String(process.env.HOMEPAGE_SONGLOFT_USER ?? "").trim();
  const password = String(process.env.HOMEPAGE_SONGLOFT_PASSWORD ?? "");

  if (!rawBase) errors.push("缺少 HOMEPAGE_SONGLOFT_URL");
  if (!username) errors.push("缺少 HOMEPAGE_SONGLOFT_USER");
  if (!password) errors.push("缺少 HOMEPAGE_SONGLOFT_PASSWORD");

  let baseUrl = "";
  if (rawBase) {
    try {
      const parsed = new URL(rawBase);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors.push("HOMEPAGE_SONGLOFT_URL 只支持 http/https");
      }
      if (parsed.username || parsed.password) {
        errors.push("HOMEPAGE_SONGLOFT_URL 不得内嵌用户名或密码");
      }
      if (parsed.search || parsed.hash) {
        errors.push("HOMEPAGE_SONGLOFT_URL 不得带查询串或片段");
      }
      if (parsed.pathname !== "/" && parsed.pathname !== "") {
        errors.push("HOMEPAGE_SONGLOFT_URL 只填根地址，子路径请写进 HOMEPAGE_SONGLOFT_SUBSONIC_PATH");
      }
      baseUrl = `${parsed.protocol}//${parsed.host}`;
    } catch {
      errors.push("HOMEPAGE_SONGLOFT_URL 不是合法 URL");
    }
  }

  const rawPath = String(process.env.HOMEPAGE_SONGLOFT_SUBSONIC_PATH ?? DEFAULT_SUBSONIC_PATH).trim();
  const pathPrefix = rawPath.replace(/\/+$/, "");
  if (!pathPrefix.startsWith("/") || pathPrefix.includes("?") || pathPrefix.includes("#")) {
    errors.push("HOMEPAGE_SONGLOFT_SUBSONIC_PATH 必须是以 / 开头的纯路径");
  }

  return { ok: errors.length === 0, errors, baseUrl, pathPrefix, username, password };
}

export function subsonicAuthParams(password) {
  const salt = randomBytes(8).toString("hex");
  const token = createHash("md5").update(password + salt).digest("hex");
  return { t: token, s: salt };
}

export function subsonicRequestUrl(config, method, extra = {}, { json = false } = {}) {
  const params = new URLSearchParams();
  params.set("u", config.username);
  params.set("v", "1.16.1");
  params.set("c", "homepage");
  for (const [key, value] of Object.entries(subsonicAuthParams(config.password))) {
    params.set(key, value);
  }
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  if (json) params.set("f", "json");
  return `${config.baseUrl}${config.pathPrefix}/${method}.view?${params.toString()}`;
}

export function cleanSongText(value, max = 120) {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, max);
}

export function normalizeQuery(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 60);
}

export function normalizeLimit(value) {
  const number = Number(Array.isArray(value) ? value[0] : value);
  if (!Number.isFinite(number) || number <= 0) return 10;
  return Math.min(20, Math.max(1, Math.floor(number)));
}

export function normalizeSearch(payload, { query, limit }) {
  const root = payload?.["subsonic-response"];
  if (!root) throw new Error("Subsonic 响应格式异常");
  if (root.status !== "ok") {
    throw new Error(root?.error?.message || `Subsonic status=${root.status}`);
  }
  const rawSongs = Array.isArray(root.searchResult3?.song)
    ? root.searchResult3.song
    : Array.isArray(root.searchResult2?.song)
      ? root.searchResult2.song
      : [];
  const seen = new Set();
  const items = [];
  for (const entry of rawSongs) {
    const id = String(entry?.id ?? "");
    const title = cleanSongText(entry?.title, 120);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const song = {
      id,
      title,
      artist: cleanSongText(entry?.artist, 60) || "未知歌手",
      album: cleanSongText(entry?.album, 80) || "未知专辑",
      duration: Number(entry?.duration) || 0,
      size: Number(entry?.size) || 0,
      contentType: cleanSongText(entry?.contentType, 40) || "audio/mpeg",
      path: cleanSongText(entry?.path, 160),
    };
    rememberSongMeta(song);
    items.push({ ...song, rank: items.length + 1 });
    if (items.length >= limit) break;
  }
  return {
    source: "songloft",
    query,
    total: items.length,
    items,
    updatedAt: new Date().toISOString(),
  };
}
