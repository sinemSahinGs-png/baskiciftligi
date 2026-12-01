"use client";

import { useEffect } from "react";

import { ensureB1PrintRuntime } from "@/components/admin/shipping-labels/b1-print-runtime";

export function ArcadeTheme() {
  useEffect(() => {
    ensureB1PrintRuntime();
  }, []);
  return null;
}
