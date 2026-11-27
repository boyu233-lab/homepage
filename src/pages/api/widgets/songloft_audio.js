import { Readable } from "node:stream";

import { withAuth } from "utils/auth";
import createLogger from "utils/logger";
import { withPublicWidgetGuard } from "utils/rate-limit";
import { songContentType, songloftConfig, subsonicRequestUrl } from "utils/songloft/subsonic";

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

  const range = typeof req.headers?.range === "string" ? req.headers.range : undefined;
  let upstream;
  try {
    const url = subsonicRequestUrl(config, "stream", { id });
    upstream = await fetch(url, {
      headers: range ? { Range: range } : {},
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error("Songloft 音频连接失败: %s", error?.message ?? String(error));
    return res.status(502).json({ error: "音频源暂不可用" });
  }

  if (!upstream.ok || !upstream.body) {
    upstream.body?.cancel();
    return res.status(502).json({ error: "音频源暂不可用" });
  }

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
