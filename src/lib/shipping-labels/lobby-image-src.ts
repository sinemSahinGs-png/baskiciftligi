const PROXY_PREFIX = "/api/admin/lobby-thumb?src=";

export function normalizeLobbyImageUrl(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return "";
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return "";
  if (trimmed.startsWith("/api/admin/lobby-thumb?")) return trimmed;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) return trimmed;
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `https://cdn.dsmcdn.com${path}`;
}

export function isAllowedLobbyImageHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === "cdn.dsmcdn.com" ||
    host.endsWith(".dsmcdn.com") ||
    host === "img-trendyol.mncdn.com" ||
    host.endsWith(".mncdn.com")
  );
}

export function lobbyDisplaySrc(raw: string | null | undefined): string {
  const url = normalizeLobbyImageUrl(raw);
  if (!url) return "";
  if (url.startsWith("/")) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !isAllowedLobbyImageHost(parsed.hostname)) {
      return "";
    }
    return `${PROXY_PREFIX}${encodeURIComponent(parsed.toString())}`;
  } catch {
    return "";
  }
}
