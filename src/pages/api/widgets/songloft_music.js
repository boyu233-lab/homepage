import { getPrivateWidgetOptions } from "utils/config/widget-helpers";
import createLogger from "utils/logger";
import { withPublicWidgetGuard } from "utils/rate-limit";
import { withAuth } from "utils/auth";
import {
  normalizeLimit,
  normalizeQuery,
  normalizeSearch,
  selectEndpoint,
  songloftConfig,
  subsonicRequestUrl,
} from "utils/songloft/subsonic";

const logger = createLogger("songloft_music");
const WIDGET_TYPE = "songloft_music";
const FETCH_TIMEOUT_MS = 8000;
const MIN_CACHE_INTERVAL_MS = 30 * 1000;
const MAX_CACHE_ENTRIES = 40;

const cache = new Map();

async function fetchSearch(endpoint, { query, limit }) {
  const url = subsonicRequestUrl(
    endpoint,
    "search3",
    { query, songCount: String(limit), songOffset: "0" },
    { json: true },
  );
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Songloft HTTP ${response.status}`);
  return response.json();
}

async function loadSearch({ endpoint, query, limit, force }) {
  // 缓存按端点隔离：同一关键词在「家」和「公司」的结果不互相污染。
  const key = `${endpoint.key}\u0000${query}\u0000${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < MIN_CACHE_INTERVAL_MS && !force) return hit.payload;

  // 按用户选择锁定单一端点，不再自动回退到另一个 NAS。
  try {
    const payload = normalizeSearch(await fetchSearch(endpoint, { query, limit }), { query, limit });
    cache.delete(key);
    cache.set(key, { at: Date.now(), payload });
    if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
    return payload;
  } catch (error) {
    logger.error("Songloft 搜索失败（%s，%s）: %s", endpoint.label, query, error?.message ?? String(error));
    throw error;
  }
}

async function handler(req, res) {
  const { index, q, limit, force, endpoint } = req.query;
  await getPrivateWidgetOptions(WIDGET_TYPE, index);

  const query = normalizeQuery(q);
  const itemLimit = normalizeLimit(limit);
  const config = songloftConfig();
  const selected = selectEndpoint(config, endpoint);

  // 把当前端点回传给前端，便于界面显示「家 / 公司」和可用端点清单。
  const endpointInfo = {
    key: selected.key,
    label: selected.endpoint?.label ?? (selected.key === "office" ? "公司" : "家"),
    available: config.endpoints.map((item) => ({ key: item.key, label: item.label })),
  };

  if (!query) {
    return res.status(200).json({
      source: "songloft",
      query: "",
      total: 0,
      items: [],
      updatedAt: null,
      configured: config.ok,
      endpoint: endpointInfo,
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
      endpoint: endpointInfo,
      error: `未配置 Songloft：${config.errors.join("；")}`,
    });
  }
  if (!selected.endpoint) {
    return res.status(200).json({
      source: "songloft",
      query,
      total: 0,
      items: [],
      updatedAt: null,
      configured: true,
      endpoint: endpointInfo,
      error: selected.key === "office"
        ? "未配置公司 NAS 的 Songloft 地址，请在环境变量中添加 HOMEPAGE_SONGLOFT_URL_REMOTE"
        : "未配置家里 NAS 的 Songloft 地址",
    });
  }

  try {
    const payload = await loadSearch({ endpoint: selected.endpoint, query, limit: itemLimit, force: force === "1" });
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).json({ ...payload, configured: true, endpoint: endpointInfo });
  } catch (error) {
    logger.error("Songloft 搜索失败 (%s，%s): %s", selected.endpoint.label, query, error?.message ?? String(error));
    return res.status(200).json({
      source: "songloft",
      query,
      total: 0,
      items: [],
      updatedAt: null,
      configured: true,
      endpoint: endpointInfo,
      error: `${selected.endpoint.label} Songloft 搜索暂不可用，请检查该 NAS 上的插件服务端模式与网络可达性`,
    });
  }
}

export default withAuth(withPublicWidgetGuard(handler, "search"));
