import { notFound } from "next/navigation";
import { VisualAuditPreview, type PreviewScreenName } from "@/components/visual-audit/visual-audit-preview";

export const metadata = {
  title: "RERAISE — visual audit preview",
  robots: "noindex, nofollow",
};

type SearchParams = Promise<{ screen?: string; winter?: string }>;

export default async function VisualAuditPage({ searchParams }: { searchParams: SearchParams }) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const screens: PreviewScreenName[] = ["home", "profile", "trophies", "achievements"];
  const screen = screens.includes(params.screen as PreviewScreenName)
    ? (params.screen as PreviewScreenName)
    : "home";
  return <VisualAuditPreview initialScreen={screen} initialWinter={params.winter !== "0"} />;
}
