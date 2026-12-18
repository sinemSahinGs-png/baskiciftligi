import { YazicilarOceanGlass } from "@/components/admin/printer-farm/yazicilar-ocean-glass";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Trendyol · Yazıcılar",
};

export default async function AdminTrendyolYazicilarPage() {
  return <YazicilarOceanGlass />;
}
