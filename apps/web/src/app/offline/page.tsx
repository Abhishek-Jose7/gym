export default function OfflinePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 text-center bg-[var(--bg)] text-[var(--ink)]">
      <div className="w-12 h-12 rounded-xl ui-card flex items-center justify-center mb-4 font-bold text-lg">
        L
      </div>
      <h1 className="text-xl font-semibold tracking-tight mb-2">You&apos;re Offline</h1>
      <p className="text-sm text-[var(--ink-2)] max-w-xs mb-6">
        Your workouts, meals, and progress photos stay saved safely on this phone.
      </p>
      <a
        href="/"
        className="px-5 py-2.5 rounded-lg btn-electric font-semibold text-sm active:scale-[0.98] transition"
      >
        Open App
      </a>
    </main>
  );
}
