import { describe, expect, it } from "vitest";

import {
  isAllowedLobbyImageHost,
  lobbyDisplaySrc,
  normalizeLobbyImageUrl,
} from "@/lib/shipping-labels/lobby-image-src";

describe("lobby image src", () => {
  it("drops missing and dummy values", () => {
    expect(normalizeLobbyImageUrl("")).toBe("");
    expect(normalizeLobbyImageUrl("null")).toBe("");
    expect(lobbyDisplaySrc(undefined)).toBe("");
  });

  it("keeps local dedicated artwork on the same origin", () => {
    expect(lobbyDisplaySrc("/images/admin/trendyol-products/fil.webp")).toBe(
      "/images/admin/trendyol-products/fil.webp",
    );
  });

  it("proxies Trendyol CDN urls so CSP img-src 'self' can load them", () => {
    const src = lobbyDisplaySrc(
      "https://cdn.dsmcdn.com/ty2002/prod/QC_PREP/20261101/18/x/1_org_zoom.jpg",
    );
    expect(src.startsWith("/api/admin/lobby-thumb?src=")).toBe(true);
    expect(src).toContain("cdn.dsmcdn.com");
  });

  it("rejects hosts outside the allowlist", () => {
    expect(isAllowedLobbyImageHost("evil.example")).toBe(false);
    expect(lobbyDisplaySrc("https://evil.example/a.jpg")).toBe("");
  });
});
