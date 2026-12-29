import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — LOCKIN",
  description: "How LOCKIN handles account data, workouts, nutrition logs, and device-only photos.",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--ink)] px-5 py-12 max-w-2xl mx-auto space-y-6">
      <div className="space-y-2">
        <a
          href="/"
          className="inline-flex items-center text-xs font-medium text-[var(--ink-3)] hover:text-[var(--ink)]"
        >
          ← Back to LOCKIN
        </a>
        <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="text-xs text-[var(--ink-3)]">Last updated: December 30, 2026</p>
      </div>

      <section className="p-5 rounded-2xl ui-card space-y-4 text-sm text-[var(--ink-2)] leading-relaxed">
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">1. Information we collect</h2>
          <p>
            When you create a LOCKIN account with an email/username or Google Sign-In, we store your email/username
            and a unique account ID to sync your workout logs, routines, custom exercises, meal entries, body
            measurements, and preferences. Passwords for non-Google accounts are stored only as salted PBKDF2-SHA256
            hashes. We never receive or store your Google password.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">2. Photos stay on your device</h2>
          <p>
            Progress photos are encrypted and stored strictly inside your device&apos;s browser storage. They are never
            uploaded to our servers. When you scan a meal photo, nutrition label, or fitness screenshot, the image is
            forwarded transiently to AI vision providers only to return an estimated breakdown and is not saved on our
            database.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">3. Notifications</h2>
          <p>
            If you opt in to meal or water reminders, we store your browser Web Push subscription endpoint, keys,
            reminder times, and UTC timezone offset solely to deliver reminders you enabled. You can turn them off
            anytime in Settings.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">4. Zero ads, zero data selling</h2>
          <p>
            LOCKIN does not sell your personal information, serve ads, or use third-party advertising trackers. All
            calorie, macro, burn, and strength benchmark numbers are estimates provided for informational purposes only.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">5. Exporting and deleting your data</h2>
          <p>
            You can export your logs or permanently delete your account, synced data, daily usage records, and push
            subscriptions directly inside <strong>Settings → Delete Account &amp; Cloud Data</strong>.
          </p>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--ink)]">6. Contact</h2>
          <p>
            See also our{" "}
            <a href="/terms" className="text-[var(--accent)] underline underline-offset-2">
              Terms of Service
            </a>
            . Questions or deletion requests:{" "}
            <a href="mailto:abhishekjose780@gmail.com" className="text-[var(--accent)] underline underline-offset-2">
              abhishekjose780@gmail.com
            </a>
          </p>
        </div>
      </section>
    </main>
  );
}
