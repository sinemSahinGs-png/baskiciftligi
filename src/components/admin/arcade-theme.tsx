"use client";

import { useEffect } from "react";

import { ensureB1PrintRuntime } from "@/components/admin/shipping-labels/b1-print-runtime";

export function ArcadeTheme() {
  useEffect(() => {
    const root = document.querySelector(".admin-shell");
    root?.classList.add("arcade-desk");
    ensureB1PrintRuntime();
    return () => root?.classList.remove("arcade-desk");
  }, []);
  return null;
}
