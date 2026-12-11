import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  emptyShippingLabelState,
  expireStalePrints,
  hydratePrintVerification,
} from "@/domain/shipping-labels/queue";
import type { ShippingLabelState } from "@/domain/shipping-labels/types";
import { forceLocalPersistence, isSupabaseConfigured } from "@/lib/env";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

const STATE_ID = "default";
const MAX_WRITE_ATTEMPTS = 8;

const storeFile = () =>
  path.join(process.cwd(), ".octo-data", "shipping-labels.json");

type Backend = "supabase" | "local";

let resolvedBackend: Backend | null = null;
let chain: Promise<unknown> = Promise.resolve();

function withProcessLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function hydrateState(parsed: Partial<ShippingLabelState> | null | undefined): ShippingLabelState {
  const empty = emptyShippingLabelState();
  const raw = parsed && typeof parsed === "object" ? parsed : {};
  const hydrated: ShippingLabelState = {
    ...empty,
    ...raw,
    settings: {
      autoPrintEnabled: Boolean(raw.settings?.autoPrintEnabled),
      autoPrintEnabledAt: raw.settings?.autoPrintEnabledAt ?? null,
    },
    packages: Array.isArray(raw.packages) ? raw.packages : [],
    autoPrintedKeys: Array.isArray(raw.autoPrintedKeys) ? raw.autoPrintedKeys : [],
    jobs: Array.isArray(raw.jobs) ? raw.jobs : [],
    autoBaselineIds: Array.isArray(raw.autoBaselineIds) ? raw.autoBaselineIds : [],
    autoBaselineOrderNumbers: Array.isArray(raw.autoBaselineOrderNumbers)
      ? raw.autoBaselineOrderNumbers
      : [],
    watchedNewOrderNumbers: Array.isArray(raw.watchedNewOrderNumbers)
      ? raw.watchedNewOrderNumbers
      : [],
    sequentialNextId: raw.sequentialNextId ?? null,
    sequentialDone: Boolean(raw.sequentialDone),
    queuePaused: Boolean(raw.queuePaused),
    cargoReadyByPackageId:
      raw.cargoReadyByPackageId && typeof raw.cargoReadyByPackageId === "object"
        ? raw.cargoReadyByPackageId
        : {},
  };
  return hydratePrintVerification(expireStalePrints(hydrated, Date.now()));
}

function isMissingShippingLabelSchema(error: unknown) {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: string }).code)
      : "";
  const message = error instanceof Error ? error.message : String(error);
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    message.includes("shipping_label_state") ||
    message.includes("schema cache")
  );
}

async function probeSupabaseBackend(): Promise<boolean> {
  const client = createServiceRoleSupabaseClient();
  if (!client) return false;
  const { error } = await client
    .from("shipping_label_state")
    .select("id")
    .eq("id", STATE_ID)
    .maybeSingle();
  if (!error) return true;
  if (isMissingShippingLabelSchema(error)) return false;
  throw error;
}

export async function resolveShippingLabelBackend(): Promise<Backend> {
  if (resolvedBackend) return resolvedBackend;

  // `next dev` + BC_FORCE_LOCAL_PERSISTENCE keeps barkod on .octo-data like before.
  if (forceLocalPersistence) {
    resolvedBackend = "local";
    return resolvedBackend;
  }

  if (isSupabaseConfigured) {
    try {
      if (await probeSupabaseBackend()) {
        resolvedBackend = "supabase";
        return resolvedBackend;
      }
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "Barkod kuyruğu için shipping_label_state tablosu yok. Supabase migration uygulayın.",
        );
      }
    } catch (error) {
      if (process.env.NODE_ENV === "production") throw error;
      if (!isMissingShippingLabelSchema(error)) throw error;
    }
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Barkod kuyruğu üretimde yerel dosyaya yazılamaz. Supabase service-role yapılandırın.",
    );
  }

  resolvedBackend = "local";
  return resolvedBackend;
}

export async function shippingLabelsQueueIsDurable(): Promise<boolean> {
  const backend = await resolveShippingLabelBackend();
  // Local disk is durable on the machine; only serverless ephemeral FS is not.
  if (backend === "local") return process.env.NODE_ENV !== "production";
  return backend === "supabase";
}

export function resetShippingLabelBackend() {
  resolvedBackend = null;
}

async function readLocalState(): Promise<ShippingLabelState> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ storeFile(), "utf8");
    return hydrateState(JSON.parse(raw) as Partial<ShippingLabelState>);
  } catch {
    return emptyShippingLabelState();
  }
}

async function writeLocalState(state: ShippingLabelState) {
  const file = storeFile();
  await mkdir(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
  await writeFile(
    /* turbopackIgnore: true */ file,
    JSON.stringify(state, null, 2),
    "utf8",
  );
}

async function readSupabaseRow(): Promise<{ state: ShippingLabelState; version: number }> {
  const client = createServiceRoleSupabaseClient();
  if (!client) {
    throw new Error("Supabase service-role yapılandırılmadı.");
  }
  const { data, error } = await client
    .from("shipping_label_state")
    .select("state, version")
    .eq("id", STATE_ID)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    const empty = emptyShippingLabelState();
    const { error: insertError } = await client.from("shipping_label_state").insert({
      id: STATE_ID,
      state: empty,
      version: 0,
      updated_at: new Date().toISOString(),
    });
    if (insertError && insertError.code !== "23505") throw insertError;
    return { state: empty, version: 0 };
  }
  return {
    state: hydrateState(data.state as Partial<ShippingLabelState>),
    version: Number(data.version ?? 0),
  };
}

async function writeSupabaseRow(
  state: ShippingLabelState,
  expectedVersion: number,
): Promise<boolean> {
  const client = createServiceRoleSupabaseClient();
  if (!client) {
    throw new Error("Supabase service-role yapılandırılmadı.");
  }
  const nextVersion = expectedVersion + 1;
  const { data, error } = await client
    .from("shipping_label_state")
    .update({
      state,
      version: nextVersion,
      updated_at: new Date().toISOString(),
    })
    .eq("id", STATE_ID)
    .eq("version", expectedVersion)
    .select("version")
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

/**
 * Serialize mutations in-process and retry on Supabase version conflicts.
 */
export async function mutateShippingLabelState<T>(
  mutator: (
    previous: ShippingLabelState,
  ) =>
    | { state: ShippingLabelState; value: T }
    | Promise<{ state: ShippingLabelState; value: T }>,
): Promise<T> {
  return withProcessLock(async () => {
    const backend = await resolveShippingLabelBackend();

    if (backend === "local") {
      const previous = await readLocalState();
      const result = await mutator(previous);
      await writeLocalState(result.state);
      return result.value;
    }

    let lastError: Error | null = null;
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
      const { state: previous, version } = await readSupabaseRow();
      const result = await mutator(previous);
      const saved = await writeSupabaseRow(result.state, version);
      if (saved) return result.value;
      lastError = new Error("Barkod kuyruğu eşzamanlı güncellendi; yeniden deneniyor.");
    }
    throw lastError ?? new Error("Barkod kuyruğu kaydedilemedi.");
  });
}

export async function loadShippingLabelStateRaw(): Promise<ShippingLabelState> {
  return withProcessLock(async () => {
    const backend = await resolveShippingLabelBackend();
    if (backend === "local") return readLocalState();
    const { state } = await readSupabaseRow();
    return state;
  });
}
