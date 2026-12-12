import { headers } from "next/headers";
import { getCurrentUser } from "@/lib/api/server";
import { defaultTripCurrency } from "@/lib/api/trip-input";
import { ScreenHeader } from "@/components/ScreenHeader";
import { NewTripForm } from "./NewTripForm";

export default async function NewTripPage() {
  const [me, incoming] = await Promise.all([getCurrentUser(), headers()]);
  const locales = (incoming.get("accept-language") ?? "").split(",")
    .map((entry) => {
      const [locale, quality] = entry.trim().split(";");
      return { locale, quality: quality ? Number(quality.trim().slice(2)) : 1 };
    })
    .filter((entry) => entry.quality > 0 && entry.quality <= 1)
    .sort((a, b) => b.quality - a.quality)
    .map((entry) => entry.locale);
  return (
    <>
      <ScreenHeader backHref="/" backLabel="Back to my trips" />
      <main className="flex flex-1 flex-col gap-6 px-5 pb-8 pt-2">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">New trip</h1>
          <p className="mt-1 text-muted">Give your trip a name. Add a destination and dates if you know them.</p>
        </div>
        <NewTripForm hasProfile={me !== null} defaultCurrency={defaultTripCurrency(locales)} />
      </main>
    </>
  );
}
