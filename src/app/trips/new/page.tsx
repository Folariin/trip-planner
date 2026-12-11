import { ScreenHeader } from "@/components/ScreenHeader";
import { NewTripForm } from "./NewTripForm";

export default function NewTripPage() {
  return (
    <>
      <ScreenHeader backHref="/" backLabel="Back to my trips" />
      <main className="flex flex-1 flex-col gap-6 px-5 pb-8 pt-2">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">New trip</h1>
          <p className="mt-1 text-muted">You can change any of this later. Friends join with a link.</p>
        </div>
        <NewTripForm />
      </main>
    </>
  );
}
