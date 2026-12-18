import type { Metadata, Viewport } from "next";

import { BarkodQuickMobile } from "@/components/barkod-quick/barkod-quick-mobile";

export const metadata: Metadata = {
  title: "Barkod · OCTO STUDIO",
  description: "Hızlı B1 barkod basımı — metin yaz, yazdır.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#0c2430",
};

export const dynamic = "force-static";

export default function BarkodQuickPage() {
  return <BarkodQuickMobile />;
}
