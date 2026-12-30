import { BackButton } from "@/components/ui/back-button";
import { Awards2026Manager } from "@/components/admin/awards-2026-manager";

export default function AdminAwards2026Page() {
  return (
    <main className="min-h-screen bg-[#07100b] px-4 py-6 text-white">
      <div className="mx-auto max-w-5xl">
        <BackButton href="/admin" className="mb-4" />
        <Awards2026Manager />
      </div>
    </main>
  );
}
