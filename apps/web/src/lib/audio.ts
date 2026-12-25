/**
 * Cross-platform tactile & audio feedback helper (PRD Section 8.2):
 * Feature-detects `navigator.vibrate` (missing on iOS Safari) and falls back
 * to crisp muteable Web Audio API clicks/chimes.
 */
let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) audioCtx = new Ctor();
  }
  return audioCtx;
}

export function playFeedback(kind: "set_done" | "timer_done" | "pr", soundEnabled: boolean = true): void {
  if (typeof window === "undefined") return;

  // Feature-detect Vibration API safely (Android Chrome supports; iOS Safari lacks)
  if ("vibrate" in navigator && typeof navigator.vibrate === "function") {
    try {
      if (kind === "set_done") navigator.vibrate(25);
      else if (kind === "timer_done") navigator.vibrate([120, 60, 120]);
      else navigator.vibrate([50, 30, 50, 30, 90]);
    } catch {
      // Ignore blocked vibration calls
    }
  }

  if (!soundEnabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume();

    const now = ctx.currentTime;
    const playTone = (freq: number, start: number, dur: number, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(gainVal, now + start);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur);
    };

    if (kind === "set_done") {
      playTone(660, 0, 0.08, 0.06);
    } else if (kind === "timer_done") {
      playTone(880, 0, 0.16, 0.12);
      playTone(1046.5, 0.18, 0.25, 0.12);
    } else {
      playTone(587.3, 0, 0.1, 0.1);
      playTone(784, 0.1, 0.12, 0.1);
      playTone(1046.5, 0.22, 0.28, 0.12);
    }
  } catch {
    // Non-fatal
  }
}
