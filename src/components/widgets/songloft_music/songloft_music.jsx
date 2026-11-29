import classNames from "classnames";
import { useSyncExternalStore, useState } from "react";
import {
  FiArrowLeft,
  FiChevronLeft,
  FiChevronRight,
  FiMusic,
  FiRefreshCw,
  FiSearch,
  FiX,
} from "react-icons/fi";
import useSWR from "swr";

import Container from "../widget/container";
import Raw from "../widget/raw";

// Songloft 音源面板：只搜索已导入 Songloft 曲库的歌曲，音频经同源 API 代理。
// YouTube 由 yt-dlp 插件导入，中文平台由洛雪插件导入，本地歌曲正常扫描入库；
// 首页不直接访问任何第三方站点，也不持有 Songloft 凭据。
const SEARCH_API = "/api/widgets/songloft_music";
const AUDIO_API = "/api/widgets/songloft_audio";
const DEFAULT_REFRESH_MS = 10 * 60 * 1000;
const MAX_QUERY_LENGTH = 60;
const RECENT_KEY = "homepage.songloftRecent";
const VOLUME_KEY = "homepage.songloftVolume";
const MUTED_KEY = "homepage.songloftMuted";
const ENDPOINT_KEY = "homepage.songloftEndpoint";
const MODE_KEY = "homepage.songloftMode";
const VIEW_KEY = "homepage.songloftView";
const EMPTY_RECENT = [];

export function formatDuration(value) {
  const seconds = Math.floor(Number(value));
  if (!Number.isFinite(seconds) || seconds <= 0) return "--:--";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

function formatUpdateTime(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`;
}

const listeners = new Set();
let cachedRaw;
let cachedRecent = EMPTY_RECENT;

function subscribe(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function getSnapshot() {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (raw === cachedRaw) return cachedRecent;
    cachedRaw = raw;
    const parsed = JSON.parse(raw || "[]");
    cachedRecent = Array.isArray(parsed)
      ? parsed.filter((entry) => typeof entry === "string" && entry.trim()).slice(0, 6)
      : EMPTY_RECENT;
  } catch {
    cachedRaw = undefined;
    cachedRecent = EMPTY_RECENT;
  }
  return cachedRecent;
}

function getServerSnapshot() {
  return EMPTY_RECENT;
}

function saveRecent(query) {
  try {
    const next = [query, ...getSnapshot().filter((entry) => entry !== query)].slice(0, 6);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    cachedRaw = undefined;
    listeners.forEach((callback) => callback());
  } catch {
    // 隐私模式下 localStorage 不可用时，搜索仍可正常使用
  }
}

// 「家 / 公司」音源选择：存 localStorage，跨刷新记忆。home=家里 NAS，office=公司 NAS。
const endpointListeners = new Set();
let cachedEndpointRaw;
let cachedEndpoint = "home";

function subscribeEndpoint(callback) {
  endpointListeners.add(callback);
  return () => endpointListeners.delete(callback);
}

function getEndpointSnapshot() {
  try {
    const raw = window.localStorage.getItem(ENDPOINT_KEY);
    if (raw === cachedEndpointRaw) return cachedEndpoint;
    cachedEndpointRaw = raw;
    cachedEndpoint = raw === "office" ? "office" : "home";
  } catch {
    cachedEndpointRaw = undefined;
    cachedEndpoint = "home";
  }
  return cachedEndpoint;
}

function getEndpointServerSnapshot() {
  return "home";
}

function saveEndpoint(key) {
  const next = key === "office" ? "office" : "home";
  if (cachedEndpoint === next && cachedEndpointRaw === next) return;
  try {
    window.localStorage.setItem(ENDPOINT_KEY, next);
    cachedEndpointRaw = next;
    cachedEndpoint = next;
    endpointListeners.forEach((callback) => callback());
  } catch {
    // 隐私模式下本次会话内仍用内存值
    cachedEndpoint = next;
    endpointListeners.forEach((callback) => callback());
  }
}

// 「在线音源 / 本地曲库」模式：默认在线，存 localStorage 记忆。
const modeListeners = new Set();
let cachedModeRaw;
let cachedMode = "online";

function subscribeMode(callback) {
  modeListeners.add(callback);
  return () => modeListeners.delete(callback);
}

function getModeSnapshot() {
  try {
    const raw = window.localStorage.getItem(MODE_KEY);
    if (raw === cachedModeRaw) return cachedMode;
    cachedModeRaw = raw;
    cachedMode = raw === "local" ? "local" : "online";
  } catch {
    cachedModeRaw = undefined;
    cachedMode = "online";
  }
  return cachedMode;
}

function getModeServerSnapshot() {
  return "online";
}

function saveMode(next) {
  const value = next === "local" ? "local" : "online";
  if (cachedMode === value && cachedModeRaw === value) return;
  try {
    window.localStorage.setItem(MODE_KEY, value);
    cachedModeRaw = value;
  } catch {
    cachedModeRaw = undefined;
  }
  cachedMode = value;
  modeListeners.forEach((callback) => callback());
}

// 「歌曲 / 歌单」视图：歌单=按专辑聚合的在线合集。存 localStorage，默认歌曲。
const viewListeners = new Set();
let cachedViewRaw;
let cachedView = "song";

function subscribeView(callback) {
  viewListeners.add(callback);
  return () => viewListeners.delete(callback);
}

function getViewSnapshot() {
  try {
    const raw = window.localStorage.getItem(VIEW_KEY);
    if (raw === cachedViewRaw) return cachedView;
    cachedViewRaw = raw;
    cachedView = raw === "playlist" ? "playlist" : "song";
  } catch {
    cachedViewRaw = undefined;
    cachedView = "song";
  }
  return cachedView;
}

function getViewServerSnapshot() {
  return "song";
}

function saveView(next) {
  const value = next === "playlist" ? "playlist" : "song";
  if (cachedView === value && cachedViewRaw === value) return;
  try {
    window.localStorage.setItem(VIEW_KEY, value);
    cachedViewRaw = value;
  } catch {
    cachedViewRaw = undefined;
  }
  cachedView = value;
  viewListeners.forEach((callback) => callback());
}

function readAudioPrefs() {
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    const parsed = raw === null ? 1 : Number(raw);
    return {
      volume: Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 1,
      muted: window.localStorage.getItem(MUTED_KEY) === "1",
    };
  } catch {
    return { volume: 1, muted: false };
  }
}

function saveAudioPrefs(element) {
  try {
    window.localStorage.setItem(VOLUME_KEY, String(element.volume));
    window.localStorage.setItem(MUTED_KEY, element.muted ? "1" : "0");
  } catch {
    // 隐私模式下不记忆，本次会话内仍可调节
  }
}

function lockAudioVolume(element) {
  if (!element) return;
  const prefs = readAudioPrefs();
  element.volume = prefs.volume;
  element.muted = prefs.muted;
}

export default function SongloftMusic({ options }) {
  const { index, label = "Songloft 音乐", limit = 10, refreshInterval = DEFAULT_REFRESH_MS } = options;
  const refreshMs = Math.max(60000, Number(refreshInterval) || DEFAULT_REFRESH_MS);
  const maxItems = Math.min(20, Math.max(1, Number(limit) || 10));

  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [currentId, setCurrentId] = useState(null);
  const [stopped, setStopped] = useState(false);
  const [audioError, setAudioError] = useState(false);
  // 歌单展开状态：{ playlistId, index, name }
  const [openPlaylist, setOpenPlaylist] = useState(null);
  const recent = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const endpoint = useSyncExternalStore(subscribeEndpoint, getEndpointSnapshot, getEndpointServerSnapshot);
  const mode = useSyncExternalStore(subscribeMode, getModeSnapshot, getModeServerSnapshot);
  const view = useSyncExternalStore(subscribeView, getViewSnapshot, getViewServerSnapshot);

  // 歌单视图固定走在线音源（本地曲库没有按专辑聚合能力）。
  const effectiveMode = view === "playlist" ? "online" : mode;
  const searchKey = query
    ? `${SEARCH_API}?${new URLSearchParams({
        index: String(index ?? 0),
        q: query,
        limit: String(maxItems),
        refreshInterval: String(refreshMs),
        endpoint,
        mode: effectiveMode,
        kind: view === "playlist" ? "playlist" : "song",
      })}`
    : null;
  const search = useSWR(searchKey, { revalidateOnFocus: false, revalidateOnReconnect: false });

  // 已展开歌单的曲目（单独 SWR），歌单模式下作为播放列表。
  const tracksKey = openPlaylist
    ? `${SEARCH_API}?${new URLSearchParams({
        kind: "playlist_tracks",
        playlistId: openPlaylist.playlistId,
        trackIndex: String(openPlaylist.index),
        endpoint,
      })}`
    : null;
  const tracksSWR = useSWR(tracksKey, { revalidateOnFocus: false, revalidateOnReconnect: false });

  const songs = Array.isArray(search.data?.items) ? search.data.items : [];
  const visibleSongs = songs.slice(0, maxItems);
  // 实际可播放列表：歌单模式展开后用曲目，歌曲模式用搜索结果。
  const playable = view === "playlist" && openPlaylist
    ? (Array.isArray(tracksSWR.data?.items) ? tracksSWR.data.items : [])
    : visibleSongs;
  const currentIndex = playable.findIndex((item) => String(item.id) === String(currentId));
  const current = !stopped && currentIndex >= 0 ? playable[currentIndex] : null;

  const resetPlayback = () => {
    setCurrentId(null);
    setStopped(false);
    setAudioError(false);
  };

  const runSearch = (text) => {
    const cleaned = String(text ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, MAX_QUERY_LENGTH);
    if (!cleaned) return;
    setDraft(cleaned);
    setQuery(cleaned);
    setOpenPlaylist(null);
    resetPlayback();
    saveRecent(cleaned);
  };

  const submit = (event) => {
    event.preventDefault();
    runSearch(draft);
  };

  const playSong = (id) => {
    setCurrentId(String(id));
    setStopped(false);
    setAudioError(false);
  };

  // 切换音源 NAS：记住选择、停止当前播放并清掉当前结果，SWR 会按新 endpoint 重新搜索。
  const switchEndpoint = (next) => {
    if (next === endpoint) return;
    saveEndpoint(next);
    resetPlayback();
  };

  // 切换在线/本地模式：opaque id 与本地 id 不通用，必须停止播放再重搜。
  const switchMode = (next) => {
    if (next === mode) return;
    saveMode(next);
    setOpenPlaylist(null);
    resetPlayback();
  };

  // 切换歌曲/歌单视图：歌单只支持在线，切歌单时清掉展开状态。
  const switchView = (next) => {
    if (next === view) return;
    saveView(next);
    setOpenPlaylist(null);
    resetPlayback();
  };

  // 点开歌单卡片：记住 playlistId+索引，SWR 拉取曲目后进入可播放列表。
  const openSonglist = (entry, cardIndex) => {
    setOpenPlaylist({
      playlistId: search.data?.playlistId,
      index: cardIndex,
      name: entry.name,
    });
    resetPlayback();
  };

  const closeSonglist = () => {
    setOpenPlaylist(null);
    resetPlayback();
  };

  const shift = (delta) => {
    if (!playable.length || currentIndex < 0) return;
    const next = (currentIndex + delta + playable.length) % playable.length;
    playSong(playable[next].id);
  };

  const refresh = () => {
    if (!searchKey) return;
    search.mutate(fetch(`${searchKey}&force=1`).then((response) => response.json()), { revalidate: false });
  };

  const endpointName = endpoint === "office" ? "公司 NAS" : "家里 NAS";
  const modeName = effectiveMode === "online" ? "在线音源" : "本地曲库";
  const viewName = view === "playlist" ? "歌单" : "歌曲";
  let emptyText = "";
  if (!query) emptyText = `当前：${endpointName} · ${viewName}，输入关键词搜索`;
  else if (search.data?.configured === false || search.data?.error) {
    emptyText = search.data.error || "Songloft 未配置";
  } else if (search.error) emptyText = "搜索暂不可用，稍后重试";
  else if (search.isValidating && !visibleSongs.length) emptyText = `正在搜索${viewName}…`;
  else if (!visibleSongs.length) emptyText = view === "playlist"
    ? "没有找到歌单，换个专辑名或歌手名试试"
    : "没有找到相关歌曲，换个关键词试试";

  return (
    <Container options={options} additionalClassNames="information-widget-bilibili_music">
      <Raw>
        <div className="bili-widget w-full">
          <div className="bili-toolbar">
            <FiSearch className="bili-toolbar-icon w-4 h-4" aria-hidden="true" />
            <span className="bili-label">{label}</span>
            <div className="inline-flex items-center rounded-full border border-violet-400/30 bg-violet-500/10 p-0.5" role="group" aria-label="选择音源 NAS">
              <button
                type="button"
                onClick={() => switchEndpoint("home")}
                aria-pressed={endpoint === "home"}
                title="使用家里 NAS 的 Songloft"
                className={classNames(
                  "rounded-full px-2 py-0.5 text-[0.66rem] leading-none transition-colors",
                  endpoint === "home" ? "bg-violet-600 text-white" : "text-violet-200/70 hover:text-white",
                )}
              >
                家
              </button>
              <button
                type="button"
                onClick={() => switchEndpoint("office")}
                aria-pressed={endpoint === "office"}
                title="使用公司 NAS 的 Songloft"
                className={classNames(
                  "rounded-full px-2 py-0.5 text-[0.66rem] leading-none transition-colors",
                  endpoint === "office" ? "bg-violet-600 text-white" : "text-violet-200/70 hover:text-white",
                )}
              >
                公司
              </button>
            </div>
            <div className="inline-flex items-center rounded-full border border-violet-400/30 bg-violet-500/10 p-0.5" role="group" aria-label="选择曲库模式">
              <button
                type="button"
                onClick={() => switchMode("online")}
                aria-pressed={mode === "online"}
                title="在线音源：网易云/酷狗/酷我/QQ/咪咕，仅在线播放"
                className={classNames(
                  "rounded-full px-2 py-0.5 text-[0.66rem] leading-none transition-colors",
                  mode === "online" ? "bg-violet-600 text-white" : "text-violet-200/70 hover:text-white",
                )}
              >
                在线
              </button>
              <button
                type="button"
                onClick={() => {
                  if (view === "playlist") switchView("song");
                  switchMode("local");
                }}
                aria-pressed={effectiveMode === "local"}
                title="本地曲库：已导入 Songloft 的歌曲（歌单视图仅支持在线音源）"
                className={classNames(
                  "rounded-full px-2 py-0.5 text-[0.66rem] leading-none transition-colors",
                  effectiveMode === "local" ? "bg-violet-600 text-white" : "text-violet-200/70 hover:text-white",
                )}
              >
                本地
              </button>
            </div>
            <div className="inline-flex items-center rounded-full border border-violet-400/30 bg-violet-500/10 p-0.5" role="group" aria-label="选择搜索视图">
              <button
                type="button"
                onClick={() => switchView("song")}
                aria-pressed={view === "song"}
                title="按歌曲搜索"
                className={classNames(
                  "rounded-full px-2 py-0.5 text-[0.66rem] leading-none transition-colors",
                  view === "song" ? "bg-violet-600 text-white" : "text-violet-200/70 hover:text-white",
                )}
              >
                歌曲
              </button>
              <button
                type="button"
                onClick={() => switchView("playlist")}
                aria-pressed={view === "playlist"}
                title="按歌单搜索：按专辑聚合，点开连续播放"
                className={classNames(
                  "rounded-full px-2 py-0.5 text-[0.66rem] leading-none transition-colors",
                  view === "playlist" ? "bg-violet-600 text-white" : "text-violet-200/70 hover:text-white",
                )}
              >
                歌单
              </button>
            </div>
            {query && search.data?.updatedAt && (
              <span className="bili-item-meta">更新于 {formatUpdateTime(search.data.updatedAt)}</span>
            )}
            <button
              type="button"
              onClick={refresh}
              disabled={!query}
              title="刷新"
              aria-label="刷新"
              className="bili-refresh"
            >
              <FiRefreshCw className={classNames("w-3.5 h-3.5", search.isValidating && "animate-spin")} />
            </button>
          </div>

          <form className="bili-search-form" onSubmit={submit} role="search">
            <input
              className="bili-search-input"
              type="search"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={view === "playlist" ? "搜索歌单：输入专辑名 / 歌手名…" : "搜索歌曲（在线音源 / 本地曲库）…"}
              aria-label={view === "playlist" ? "搜索歌单" : "搜索歌曲"}
              maxLength={MAX_QUERY_LENGTH}
            />
            <button type="submit" className="bili-search-btn" aria-label="搜索" title="搜索">
              <FiSearch className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>

          {!query && recent.length > 0 && (
            <div className="bili-recent">
              <span className="bili-recent-label">最近搜索</span>
              {recent.map((entry) => (
                <button key={entry} type="button" onClick={() => runSearch(entry)} title={`搜索 ${entry}`}>
                  {entry}
                </button>
              ))}
            </div>
          )}

          {!query && (
            <div className="bili-suggest">
              <span>试试：</span>
              {(view === "playlist" ? ["范特西", "周杰伦", "叶惠美", "林俊杰"] : ["周杰伦", "Lo-Fi", "纯音乐", "白噪音"]).map((entry) => (
                <button key={entry} type="button" onClick={() => runSearch(entry)} title={`搜索 ${entry}`}>
                  {entry}
                </button>
              ))}
            </div>
          )}

          {current && (
            <div className="bili-player bili-audio-player">
              <div className="bili-player-bar">
                <button
                  type="button"
                  className="bili-back"
                  onClick={() => setStopped(true)}
                  aria-label="停止播放"
                  title="停止播放"
                >
                  <FiX className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>停止</span>
                </button>
                <span className="bili-now-title" title={current.title}>
                  {current.title}
                </span>
              </div>

              <div className="bili-audio-body">
                <span className="bili-audio-art" aria-hidden="true">
                  <FiMusic className="w-6 h-6" />
                </span>
                <span className="bili-audio-info">
                  <span className="bili-audio-title">{current.title}</span>
                  <span className="bili-item-meta">
                    {current.artist} · {current.album} · {formatDuration(current.duration)} · 仅音频播放
                  </span>
                </span>
              </div>

              <audio
                key={current.id}
                ref={lockAudioVolume}
                className="bili-audio-el"
                src={`${AUDIO_API}?id=${encodeURIComponent(current.id)}&endpoint=${endpoint}`}
                controls
                autoPlay
                preload="metadata"
                onPlay={(event) => lockAudioVolume(event.currentTarget)}
                onVolumeChange={(event) => saveAudioPrefs(event.currentTarget)}
                onEnded={() => shift(1)}
                onError={() => setAudioError(true)}
              >
                <track kind="captions" />
              </audio>

              {audioError && <div className="bili-audio-error">音频加载失败：请检查 Songloft 播放权限与音源直链</div>}

              <div className="bili-player-controls">
                <button type="button" onClick={() => shift(-1)} aria-label="上一个" title="上一个">
                  <FiChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="bili-item-meta">
                  {currentIndex + 1} / {playable.length} · {current.artist}
                </span>
                <button type="button" onClick={() => shift(1)} aria-label="下一个" title="下一个">
                  <FiChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* 歌单视图：展开后显示曲目，未展开显示歌单卡片 */}
          {view === "playlist" && openPlaylist && (
            <div className="bili-playlist-bar">
              <button
                type="button"
                className="bili-back"
                onClick={closeSonglist}
                aria-label="返回歌单列表"
                title="返回歌单列表"
              >
                <FiArrowLeft className="w-3 h-3" aria-hidden="true" />
                <span>歌单列表</span>
              </button>
              <span className="bili-now-title" title={openPlaylist.name}>{openPlaylist.name}</span>
            </div>
          )}

          {view === "playlist" && openPlaylist && tracksSWR.data?.error && (
            <div className="bili-audio-error">{tracksSWR.data.error}</div>
          )}
          {view === "playlist" && openPlaylist && tracksSWR.isValidating && !playable.length && (
            <div className="bili-empty">正在读取歌单曲目…</div>
          )}

          <ul className={classNames("bili-list", (current || openPlaylist) && "bili-list-scrollable")}>
            {emptyText && view === "song" && (
              <li key="empty-song" className={classNames("bili-empty", !query && "bili-empty-start")}>{emptyText}</li>
            )}
            {emptyText && view === "playlist" && !openPlaylist && (
              <li key="empty-playlist" className={classNames("bili-empty", !query && "bili-empty-start")}>{emptyText}</li>
            )}

            {/* 歌单卡片列表 */}
            {view === "playlist" && !openPlaylist && visibleSongs.map((entry, cardIndex) => (
              <li key={`${entry.name}-${cardIndex}`} className="bili-list-item">
                <button
                  type="button"
                  className="bili-play-btn"
                  onClick={() => openSonglist(entry, cardIndex)}
                  aria-label={`打开歌单 ${entry.name}`}
                  title={`${entry.name} · ${entry.artist} · ${entry.trackCount} 首`}
                >
                  <span className="bili-rank" aria-hidden="true">
                    {entry.cover ? (
                      <span
                        className="w-6 h-6 rounded block bg-center bg-cover bg-no-repeat"
                        style={{ backgroundImage: `url("${entry.cover.replace(/["\\]/g, "")}")` }}
                      />
                    ) : (
                      <FiMusic className="w-4 h-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="bili-item-title">{entry.name}</span>
                  <span className="bili-item-meta">
                    {entry.artist} · {entry.trackCount} 首
                  </span>
                </button>
              </li>
            ))}

            {/* 歌曲列表 / 展开后的歌单曲目 */}
            {(view === "song" || openPlaylist) && playable.map((item) => (
              <li
                key={item.id}
                className={classNames("bili-list-item", current && current.id === item.id && "bili-list-item-playing")}
              >
                <button
                  type="button"
                  className="bili-play-btn"
                  onClick={() => playSong(item.id)}
                  aria-label={`播放 ${item.title}`}
                  aria-current={current && current.id === item.id ? "true" : undefined}
                  title={`${item.title} · ${item.artist} · ${item.album}`}
                >
                  <span className="bili-rank">{item.rank}</span>
                  <span className="bili-item-title">{item.title}</span>
                  <span className="bili-item-meta">
                    {item.artist} · {formatDuration(item.duration)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Raw>
    </Container>
  );
}
