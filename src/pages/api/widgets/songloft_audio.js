import { Readable } from "node:stream";

import { withAuth } from "utils/auth";
import createLogger from "utils/logger";
import { withPublicWidgetGuard } from "utils/rate-limit";
import {
  selectEndpoint,
  songContentType,
  songloftConfig,
  subsonicRequestUrl,
} from "utils/songloft/subsonic";
import { getStoredSong, resolveOnlineUrl } from "utils/songloft/online";

const logger = createLogger("songloft_audio");
const FETCH_TIMEOUT_MS = 10000;

// id 两种形态：纯数字=本地曲库 Subsonic id；24 位 hex=在线音源 opaque id（服务端签发）。
function parseSongId(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  if (/^\d{1,20}$/.test(id)) {
    const number = Number(id);
    return Number.isSafeInteger(number) && number > 0 ? id : null;
  }
  if (/^[a-f0-9]{24}$/.test(id)) return id;
  return null;
}

function usableContentType(value) {
  const type = String(value ?? "").toLowerCase();
  return type.startsWith("audio/") ? type : "";
}

// 少数在线 CDN 会校验 Referer；按域名给出常见值，其余不发送（多数直链无需 Referer）。
function refererFor(url) {
  try {
    const host = new URL(url).hostname;
    if (host.endsWith("kuwo.cn")) return "https://www.kuwo.cn/";
    if (host.endsWith("kugou.com")) return "https://www.kugou.com/";
    if (host.endsWith("qq.com")) return "https://y.qq.com/";
    if (host.endsWith("music.126.net") || host.endsWith("126.net")) return "https://music.163.com/";
  } catch {
    // 下游 fetch 会自行处理非法 URL；这里不抛错。
  }
  return "";
}

async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const id = parseSongId(req.query?.id);
  if (!id) return res.status(400).json({ error: "invalid song id" });

  const config = songloftConfig();
  if (!config.ok) return res.status(503).json({ error: "Songloft 未配置" });

  // 按前端「家 / 公司」选择锁定单一端点，不在中途换源。
  const { key, endpoint } = selectEndpoint(config, req.query?.endpoint);
  if (!endpoint) {
    return res.status(503).json({
      error: key === "office"
        ? "未配置公司 NAS 的 Songloft 地址（HOMEPAGE_SONGLOFT_URL_REMOTE）"
        : "未配置家里 NAS 的 Songloft 地址",
    });
  }

  // 判断是本地曲库还是在线音源，分别解析出真实的音频 URL。
  const isOnline = /^[a-f0-9]{24}$/.test(id);
  let upstreamUrl;
  if (isOnline) {
    const stored = getStoredSong(id, key);
    if (!stored) return res.status(400).json({ error: "invalid song id or expired" });
    try {
      upstreamUrl = await resolveOnlineUrl(endpoint, stored, { quality: req.query?.quality });
    } catch (error) {
      logger.error("在线音源解析失败（%s）: %s", endpoint.label, error?.message ?? String(error));
    }
    if (!upstreamUrl) return res.status(502).json({ error: `${endpoint.label} 在线音源直链不可用` });
  } else {
    upstreamUrl = subsonicRequestUrl(endpoint, "stream", { id });
  }

  const range = typeof req.headers?.range === "string" ? req.headers.range : undefined;
  const referer = refererFor(upstreamUrl);
  const upstreamHeaders = {};
  if (range) upstreamHeaders.Range = range;
  if (referer) upstreamHeaders.Referer = referer;
  let upstream;
  try {
    const candidate = await fetch(upstreamUrl, {
      headers: upstreamHeaders,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (candidate.ok && candidate.body) {
      upstream = candidate;
    } else {
      candidate.body?.cancel();
      logger.error("Songloft 音频源不可用（%s）: HTTP %s", endpoint.label, candidate.status);
    }
  } catch (error) {
    logger.error("Songloft 音频连接失败（%s）: %s", endpoint.label, error?.message ?? String(error));
  }

  if (!upstream) return res.status(502).json({ error: `${endpoint.label} 音频源暂不可用` });

  res.statusCode = upstream.status;
  const contentType =
    usableContentType(upstream.headers.get("content-type")) ||
    usableContentType(songContentType(id)) ||
    "audio/mpeg";
  res.setHeader("Content-Type", contentType);
  for (const header of ["content-range", "accept-ranges", "content-length", "etag", "last-modified"]) {
    const value = upstream.headers.get(header);
    if (value) res.setHeader(header, value);
  }
  res.setHeader("Cache-Control", "private, no-store");

  if (req.method === "HEAD") {
    upstream.body.cancel();
    return res.end();
  }

  const stream = Readable.fromWeb(upstream.body);
  await new Promise((resolve) => {
    stream.on("end", resolve);
    stream.on("error", (error) => {
      logger.error("Songloft 音频转发中断: %s", error?.message ?? String(error));
      resolve();
    });
    res.on("close", () => {
      stream.destroy();
      resolve();
    });
    stream.pipe(res);
  });
  return undefined;
}

export default withAuth(withPublicWidgetGuard(handler, "audio"));
