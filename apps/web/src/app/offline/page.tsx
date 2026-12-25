export default function OfflinePage() {
  return (
    <main className="min-h-screen bg-[#0A0A0A] text-[#F4F4F5] flex flex-col items-center justify-center px-6 text-center">
      <div className="w-14 h-14 rounded-2xl bg-[#141416] border border-[#242428] flex items-center justify-center mb-5">
        <span className="text-[#10B981] font-bold text-xl">L</span>
      </div>
      <h1 className="text-xl font-semibold tracking-tight mb-2">You&apos;re Offline</h1>
      <p className="text-sm text-[#A1A1AA] max-w-xs mb-6">
        Your workouts, rest timers, exercise library, and nutrition logs are safe on-device in IndexedDB.
      </p>
      <a
        href="/"
        className="px-5 py-2.5 rounded-xl bg-[#10B981] text-[#0A0A0A] font-semibold text-sm active:scale-[0.98] transition"
      >
        Open Cached App
      </a>
    </main>
  );
}
