// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { swrMock } = vi.hoisted(() => ({ swrMock: vi.fn() }));

vi.mock("swr", () => ({ default: swrMock }));
vi.mock("../widget/container", () => ({
  default: ({ children }) => <div data-testid="container">{children}</div>,
}));
vi.mock("../widget/raw", () => ({ default: ({ children }) => <>{children}</> }));

import SongloftMusic from "./songloft_music";

const PLAYLIST_ID = `pl${"a".repeat(22)}`;
const playlistsPayload = {
  source: "songloft-playlists",
  playlistId: PLAYLIST_ID,
  total: 1,
  items: [
    { name: "范特西2", artist: "周杰伦", cover: "", platform: "wy", trackCount: 3, index: 0 },
  ],
  updatedAt: "2026-11-29T00:00:00.000Z",
};
const tracksPayload = {
  source: "songloft-playlists",
  total: 2,
  items: [
    { id: "b".repeat(24), title: "爱在西元前", artist: "周杰伦", album: "范特西2", duration: 235, rank: 1 },
    { id: "c".repeat(24), title: "简单爱", artist: "周杰伦", album: "范特西2", duration: 250, rank: 2 },
  ],
};

function mockSWR({ playlistMode = false, tracks = tracksPayload } = {}) {
  swrMock.mockImplementation((key) => {
    if (typeof key === "string" && key.includes("kind=playlist_tracks")) {
      return { data: tracks, error: undefined, isValidating: false, mutate: vi.fn() };
    }
    // 无 query 时（key=null）返回空数据，贴近真实行为。
    if (!key) return { data: undefined, error: undefined, isValidating: false, mutate: vi.fn() };
    const data = playlistMode ? playlistsPayload : { source: "songloft-online", total: 0, items: [] };
    return { data, error: undefined, isValidating: false, mutate: vi.fn() };
  });
}

function searchFor(text) {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
  const form = screen.getByRole("search");
  fireEvent.submit(form);
}

describe("components/widgets/songloft_music — 歌单视图", () => {
  beforeEach(() => {
    window.localStorage.clear();
    swrMock.mockReset();
    global.fetch = vi.fn(async () => ({ json: async () => ({}) }));
  });

  it("默认歌曲视图，工具栏有歌曲/歌单开关", () => {
    mockSWR();
    render(<SongloftMusic options={{ index: 0 }} />);
    expect(screen.getByRole("group", { name: "选择搜索视图" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "歌曲" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "歌单" })).toHaveAttribute("aria-pressed", "false");
  });

  it("切到歌单视图后搜索走 kind=playlist 并展示歌单卡片", () => {
    mockSWR({ playlistMode: true });
    render(<SongloftMusic options={{ index: 0 }} />);
    fireEvent.click(screen.getByRole("button", { name: "歌单" }));
    expect(screen.getByRole("button", { name: "歌单" })).toHaveAttribute("aria-pressed", "true");
    searchFor("范特西");
    expect(screen.getByRole("button", { name: "打开歌单 范特西2" })).toBeInTheDocument();
    expect(screen.getByTitle("范特西2 · 周杰伦 · 3 首")).toBeInTheDocument();
    const keys = swrMock.mock.calls.map((c) => String(c[0])).filter((k) => k.includes("kind="));
    expect(keys.some((k) => k.includes("kind=playlist") && !k.includes("playlist_tracks"))).toBe(true);
  });

  it("点开歌单卡片展开曲目并可播放", () => {
    mockSWR({ playlistMode: true });
    render(<SongloftMusic options={{ index: 0 }} />);
    fireEvent.click(screen.getByRole("button", { name: "歌单" }));
    searchFor("范特西");
    fireEvent.click(screen.getByRole("button", { name: "打开歌单 范特西2" }));
    expect(screen.getByRole("button", { name: "播放 爱在西元前" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "播放 简单爱" })).toBeInTheDocument();
    const keys = swrMock.mock.calls.map((c) => String(c[0]));
    expect(keys.some((k) => k.includes("kind=playlist_tracks"))).toBe(true);
  });

  it("歌单视图记忆到 localStorage，刷新后保持", () => {
    mockSWR();
    const { unmount } = render(<SongloftMusic options={{ index: 0 }} />);
    fireEvent.click(screen.getByRole("button", { name: "歌单" }));
    expect(window.localStorage.getItem("homepage.songloftView")).toBe("playlist");
    unmount();
    mockSWR();
    render(<SongloftMusic options={{ index: 0 }} />);
    expect(screen.getByRole("button", { name: "歌单" })).toHaveAttribute("aria-pressed", "true");
  });
});
