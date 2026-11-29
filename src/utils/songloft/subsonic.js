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

// 地址解析只取协议+主机+路径前缀；路径前缀用于反向代理子目录（如 /songloft）。
function parseEndpointUrl(rawValue, envName, errors, required) {
  const raw = String(rawValue ?? "").trim();
  if (!raw) {
    if (required) errors.push(`缺少 ${envName}`);
    return null;
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    errors.push(`${envName} 不是合法 URL`);
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    errors.push(`${envName} 只支持 http/https`);
    return null;
  }
  if (parsed.username || parsed.password) {
    errors.push(`${envName} 不得内嵌用户名或密码`);
    return null;
  }
  if (parsed.search || parsed.hash) {
    errors.push(`${envName} 不得带查询串或片段`);
    return null;
  }
  return {
    baseUrl: `${parsed.protocol}//${parsed.host}`,
    basePath: parsed.pathname.replace(/\/+$/, ""),
  };
}

function normalizeSubsonicPath(rawValue, envName, errors) {
  const raw = String(rawValue ?? DEFAULT_SUBSONIC_PATH).trim();
  const path = (raw || DEFAULT_SUBSONIC_PATH).replace(/\/+$/, "");
  if (!path.startsWith("/") || path.includes("?") || path.includes("#")) {
    errors.push(`${envName} 必须是以 / 开头的纯路径`);
    return DEFAULT_SUBSONIC_PATH;
  }
  return path;
}

// URL 路径前缀与 Subsonic 路径拼接；若后者已含前缀则不重复。
function joinPrefix(basePath, subsonicPath) {
  if (!basePath || basePath === "/") return subsonicPath;
  if (subsonicPath === basePath || subsonicPath.startsWith(`${basePath}/`)) return subsonicPath;
  return `${basePath}${subsonicPath}`;
}

export function songloftConfig() {
  const errors = [];
  // 主地址（本地 / 同机 NAS）必填；远程地址可选，用于 Songloft 在另一台 NAS 的场景。
  const primaryUrl = parseEndpointUrl(process.env.HOMEPAGE_SONGLOFT_URL, "HOMEPAGE_SONGLOFT_URL", errors, true);
  const remoteUrl = parseEndpointUrl(process.env.HOMEPAGE_SONGLOFT_URL_REMOTE, "HOMEPAGE_SONGLOFT_URL_REMOTE", errors, false);

  const username = String(process.env.HOMEPAGE_SONGLOFT_USER ?? "").trim();
  const password = String(process.env.HOMEPAGE_SONGLOFT_PASSWORD ?? "");
  if (!username) errors.push("缺少 HOMEPAGE_SONGLOFT_USER");
  if (!password) errors.push("缺少 HOMEPAGE_SONGLOFT_PASSWORD");

  const primaryPath = normalizeSubsonicPath(
    process.env.HOMEPAGE_SONGLOFT_SUBSONIC_PATH,
    "HOMEPAGE_SONGLOFT_SUBSONIC_PATH",
    errors,
  );
  const remotePathRaw = process.env.HOMEPAGE_SONGLOFT_SUBSONIC_PATH_REMOTE;
  const remotePath =
    remotePathRaw === undefined || String(remotePathRaw).trim() === ""
      ? primaryPath
      : normalizeSubsonicPath(remotePathRaw, "HOMEPAGE_SONGLOFT_SUBSONIC_PATH_REMOTE", errors);

  // 远程实例若与本地是不同账号，可用 *_REMOTE 覆盖；留空则复用主凭据。
  const remoteUserRaw = process.env.HOMEPAGE_SONGLOFT_USER_REMOTE;
  const remotePassRaw = process.env.HOMEPAGE_SONGLOFT_PASSWORD_REMOTE;
  const remoteUser =
    remoteUserRaw === undefined || String(remoteUserRaw).trim() === ""
      ? username
      : String(remoteUserRaw).trim();
  const remotePass = remotePassRaw === undefined || String(remotePassRaw) === "" ? password : String(remotePassRaw);

  const endpoints = [];
  if (primaryUrl) {
    endpoints.push({
      key: "home",
      label: "家",
      baseUrl: primaryUrl.baseUrl,
      // rootPath 是反代子目录前缀（如 /songloft），在线音源 API 直接挂在它下面。
      rootPath: primaryUrl.basePath,
      pathPrefix: joinPrefix(primaryUrl.basePath, primaryPath),
      username,
      password,
    });
  }
  if (remoteUrl) {
    endpoints.push({
      key: "office",
      label: "公司",
      baseUrl: remoteUrl.baseUrl,
      rootPath: remoteUrl.basePath,
      pathPrefix: joinPrefix(remoteUrl.basePath, remotePath),
      username: remoteUser,
      password: remotePass,
    });
  }

  const first = endpoints[0] ?? {};
  return {
    ok: errors.length === 0 && endpoints.length > 0,
    errors,
    endpoints,
    // 兼容旧的直接调用方式：顶层暴露主端点字段。
    baseUrl: first.baseUrl ?? "",
    pathPrefix: first.pathPrefix ?? primaryPath,
    username,
    password,
  };
}

// 前端「家 / 公司」开关传 home/office；兼容旧值 local/remote。
// 未识别或缺失时统一回落到 home（家里 NAS 那份 homepage 的默认音源）。
export function normalizeEndpointKey(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  const key = String(raw ?? "").trim().toLowerCase();
  if (key === "office" || key === "remote" || key === "company") return "office";
  return "home";
}

// 按用户选择锁定单一端点：不再自动遍历回退。
// 返回 { key, endpoint }；选中端点未配置时 endpoint 为 null，由调用方给出明确提示。
export function selectEndpoint(config, requested) {
  const key = normalizeEndpointKey(requested);
  const endpoint = config.endpoints.find((item) => item.key === key) ?? null;
  return { key, endpoint };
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
