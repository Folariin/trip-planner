export default function Home() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 px-6 py-16">
      <h1 className="text-3xl font-semibold">Trip Planner</h1>
      <p className="text-stone-600">
        Plan a trip with your friends in one place: where you&apos;re staying, what you&apos;re
        doing, and who owes what.
      </p>
      {/* Milestone 1: "Create a trip" button and "My trips" list go here. */}
      <button
        type="button"
        disabled
        className="rounded-lg bg-stone-900 px-4 py-3 font-medium text-white opacity-50"
      >
        Create a trip (coming soon)
      </button>
    </main>
  );
}
