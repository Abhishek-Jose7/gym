/**
 * Device & Browser Guardrails:
 *  - Heuristic Private/Incognito browsing detection so users aren't shocked if IndexedDB wipes on tab close.
 *  - BroadcastChannel multi-tab sync notification so desktop/mobile tabs never silently overwrite each other.
 */

const CHANNEL_NAME = "lockin-sync";

export async function detectIncognitoBrowsing(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    if ("storage" in navigator && "estimate" in navigator.storage) {
      const { quota } = await navigator.storage.estimate();
      // Chrome/Edge incognito typically caps quota well under ~120MB–300MB
      if (typeof quota === "number" && quota > 0 && quota < 180 * 1024 * 1024) {
        return true;
      }
    }
    if ("indexedDB" in window && typeof navigator.storage?.persisted === "function") {
      // Safari private browsing allows IndexedDB but often denies persistent storage and has very small quotas
      const testKey = "__lockin_private_probe__";
      try {
        window.localStorage.setItem(testKey, "1");
        window.localStorage.removeItem(testKey);
      } catch {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!sharedChannel) {
    sharedChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return sharedChannel;
}

export function broadcastDataChange(reason: string): void {
  try {
    getChannel()?.postMessage({ type: "DATA_CHANGED", reason, ts: Date.now() });
  } catch {
    // Ignore unsupported environments
  }
}

export function subscribeMultiTabChanges(onChange: (reason: string) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const handler = (ev: MessageEvent) => {
    if (ev.data?.type === "DATA_CHANGED") {
      onChange(String(ev.data.reason || "sync"));
    }
  };
  ch.addEventListener("message", handler);
  return () => ch.removeEventListener("message", handler);
}
