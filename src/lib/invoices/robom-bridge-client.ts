import "server-only";

export type RobomBridgeStatus = {
  ok: boolean;
  loggedIn: boolean;
  code: string;
  message: string;
  url?: string | null;
  captcha?: boolean;
  profileDir?: string;
};

export type RobomBridgeHealth = {
  ok: boolean;
  service?: string;
  allowApprove?: boolean;
  status?: RobomBridgeStatus;
  error?: string;
};

export type RobomDraftPreview = {
  ok: boolean;
  code: string;
  message: string;
  draft?: {
    orderNumber: string;
    buyerName: string | null;
    amountTry: number | null;
    invoiceNumber: string | null;
    status: string;
    approveVisible: boolean;
    alreadyIssued: boolean;
    rowText?: string;
  } | null;
  comparison?: { buyerOk: boolean; amountOk: boolean; orderOk: boolean };
  candidates?: string[];
  url?: string;
};

function bridgeBase() {
  return (process.env.ROBOM_BRIDGE_URL || "http://127.0.0.1:47821").replace(/\/$/, "");
}

async function bridgeFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(`${bridgeBase()}${path}`, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    const json = (await response.json().catch(() => ({}))) as T & { message?: string };
    if (!response.ok) {
      const err = new Error(
        (json as { message?: string }).message || `Robom köprüsü ${response.status}`,
      );
      (err as Error & { payload?: T }).payload = json;
      throw err;
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export async function getRobomBridgeHealth(): Promise<RobomBridgeHealth> {
  try {
    return await bridgeFetch<RobomBridgeHealth>("/health");
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message.includes("abort")
            ? "Robom köprüsü yanıt vermedi."
            : error.message
          : "Robom köprüsü kapalı.",
    };
  }
}

export async function openRobomBridgeSession(): Promise<RobomBridgeStatus> {
  return bridgeFetch<RobomBridgeStatus>("/session/open", { method: "POST", body: "{}" });
}

export type RobomDraftScan = {
  ok: boolean;
  message?: string;
  url?: string;
  parsed?: Array<{
    orderNumber: string;
    meta: string;
    amountTry: number | null;
    statusLabel: string;
    looksDraft: boolean;
  }>;
  draftish?: Array<{
    orderNumber: string;
    meta?: string;
    amountTry: number | null;
    statusLabel?: string;
    looksDraft: boolean;
    text?: string;
  }>;
};

export async function scanRobomDrafts(): Promise<RobomDraftScan> {
  try {
    return await bridgeFetch<RobomDraftScan>("/drafts/scan", {
      method: "POST",
      body: "{}",
    });
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Robom tarama başarısız.",
      parsed: [],
      draftish: [],
    };
  }
}

export async function previewRobomDraft(input: {
  orderNumber: string;
  buyerName?: string;
  amountTry?: number | null;
}): Promise<RobomDraftPreview> {
  try {
    return await bridgeFetch<RobomDraftPreview>("/drafts/preview", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    const payload = (error as Error & { payload?: RobomDraftPreview }).payload;
    if (payload) return payload;
    return {
      ok: false,
      code: "BRIDGE_ERROR",
      message: error instanceof Error ? error.message : "Önizleme başarısız.",
      draft: null,
    };
  }
}

export async function approveRobomDraft(input: {
  orderNumber: string;
  buyerName?: string;
  amountTry?: number | null;
  confirm: boolean;
}): Promise<RobomDraftPreview & { code: string }> {
  try {
    return await bridgeFetch("/drafts/approve", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    const payload = (error as Error & { payload?: RobomDraftPreview }).payload;
    if (payload) return payload as RobomDraftPreview & { code: string };
    return {
      ok: false,
      code: "BRIDGE_ERROR",
      message: error instanceof Error ? error.message : "Onay başarısız.",
      draft: null,
    };
  }
}
