"use client";

import { ensureB1PrintRuntime } from "@/components/admin/shipping-labels/b1-print-runtime";
import { useEffect } from "react";

export function AdminPrintRuntime() {
  useEffect(() => {
    ensureB1PrintRuntime();
  }, []);
  return null;
}
