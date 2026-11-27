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

const logger = createLogger("songloft_audio");
const FETCH_TIMEOUT_MS = 10000;

function parseSongId(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !/^\d{1,20}$/.test(raw.trim())) return null;
  const id = Number(raw.trim());
  return Number.isSafeInteger(id) && id > 0 ? String(id) : null;
}

function usableContentType(value) {
  const type = String(value ?? "").toLowerCase();
  return type.startsWith("audio/") ? type : "";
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

  const range = typeof req.headers?.range === "string" ? req.headers.range : undefined;
  let upstream;
  try {
    const url = subsonicRequestUrl(endpoint, "stream", { id });
    const candidate = await fetch(url, {
      headers: range ? { Range: range } : {},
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
