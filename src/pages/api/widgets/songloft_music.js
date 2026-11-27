import { getPrivateWidgetOptions } from "utils/config/widget-helpers";
import createLogger from "utils/logger";
import { withPublicWidgetGuard } from "utils/rate-limit";
import { withAuth } from "utils/auth";
import {
  normalizeLimit,
  normalizeQuery,
  normalizeSearch,
  songloftConfig,
  subsonicRequestUrl,
} from "utils/songloft/subsonic";

const logger = createLogger("songloft_music");
const WIDGET_TYPE = "songloft_music";
const FETCH_TIMEOUT_MS = 8000;
const MIN_CACHE_INTERVAL_MS = 30 * 1000;
const MAX_CACHE_ENTRIES = 40;

const cache = new Map();

async function loadSearch({ config, query, limit, force }) {
  const key = `${query}\u0000${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < MIN_CACHE_INTERVAL_MS && !force) return hit.payload;

  const url = subsonicRequestUrl(
    config,
    "search3",
    { query, songCount: String(limit), songOffset: "0" },
    { json: true },
  );
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Songloft HTTP ${response.status}`);
  const payload = normalizeSearch(await response.json(), { query, limit });
  cache.delete(key);
  cache.set(key, { at: Date.now(), payload });
  if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  return payload;
}

async function handler(req, res) {
  const { index, q, limit, force } = req.query;
  await getPrivateWidgetOptions(WIDGET_TYPE, index);

  const query = normalizeQuery(q);
  const itemLimit = normalizeLimit(limit);
  const config = songloftConfig();

  if (!query) {
    return res.status(200).json({
      source: "songloft",
      query: "",
      total: 0,
      items: [],
      updatedAt: null,
      configured: config.ok,
    });
  }
  if (!config.ok) {
    return res.status(200).json({
      source: "songloft",
      query,
      total: 0,
      items: [],
      updatedAt: null,
      configured: false,
      error: `未配置 Songloft：${config.errors.join("；")}`,
    });
  }

  try {
    const payload = await loadSearch({ config, query, limit: itemLimit, force: force === "1" });
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).json({ ...payload, configured: true });
  } catch (error) {
    logger.error("Songloft 搜索失败 (%s): %s", query, error?.message ?? String(error));
    return res.status(200).json({
      source: "songloft",
      query,
      total: 0,
      items: [],
      updatedAt: null,
      configured: true,
      error: "Songloft 搜索暂不可用，请检查插件服务端模式与凭据",
    });
  }
}

export default withAuth(withPublicWidgetGuard(handler, "search"));
