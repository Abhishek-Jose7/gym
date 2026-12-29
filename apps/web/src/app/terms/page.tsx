import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service — LOCKIN",
  description: "Terms of service for using the LOCKIN fitness and nutrition PWA.",
};

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--ink)] px-5 py-12 max-w-2xl mx-auto space-y-6">
      <div className="space-y-2">
        <a
          href="/"
          className="inline-flex items-center text-xs font-medium text-[var(--ink-3)] hover:text-[var(--ink)]"
        >
          ← Back to LOCKIN
        </a>
        <h1 className="text-3xl font-bold tracking-tight">Terms of Service</h1>
        <p className="text-xs text-[var(--ink-3)]">Last updated: December 30, 2026</p>
      </div>

      <section className="p-5 rounded-2xl ui-card space-y-4 text-sm text-[var(--ink-2)] leading-relaxed">
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">1. Service overview</h2>
          <p>
            LOCKIN is a personal workout, habit, and nutrition logging web app provided &ldquo;as is&rdquo; without
            warranties of uptime, accuracy, or fitness for a particular purpose.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">2. Estimates only — not medical advice</h2>
          <p>
            All calories, macronutrients, activity burns, daily targets, strength ranks, and AI scan outputs are{" "}
            <strong className="text-[var(--ink)]">estimates</strong> for informational reference only and are not
            guaranteed to be accurate. LOCKIN does not provide medical, clinical nutrition, or physical therapy advice.
            Consult a qualified professional before starting any training or diet program.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">3. Your account and fair use</h2>
          <p>
            You are responsible for keeping your account credentials secure and for any content you submit. Automated
            abuse, bypassing daily AI scan limits, or attempting to disrupt the service may result in rate limiting or
            account removal.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">4. Device-only encrypted data</h2>
          <p>
            Progress photos remain encrypted on your device only. Clearing browser data or losing your device without
            exporting a backup will permanently remove those photos — we cannot recover them for you.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">5. Changes and termination</h2>
          <p>
            Features, limits, and these terms may be updated as the app evolves. You can stop using LOCKIN and delete
            your account and synced cloud data at any time from <strong>Settings → Delete Account &amp; Cloud Data</strong>.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">6. Privacy &amp; contact</h2>
          <p>
            See our{" "}
            <a href="/privacy" className="text-[var(--accent)] underline underline-offset-2">
              Privacy Policy
            </a>{" "}
            for details on how data is handled. Questions:{" "}
            <a href="mailto:abhishekjose780@gmail.com" className="text-[var(--accent)] underline underline-offset-2">
              abhishekjose780@gmail.com
            </a>
          </p>
        </div>
      </section>
    </main>
  );
}
