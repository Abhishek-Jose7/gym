export type InstallPlatform = "ios" | "android" | "desktop";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type InstallStepIcon = "share" | "plus" | "menu" | "download" | "external";

export interface InstallStep {
  title: string;
  detail: string;
  icon: InstallStepIcon;
}

export interface InstallInstructions {
  platform: InstallPlatform;
  heading: string;
  subheading: string;
  warning?: string;
  steps: InstallStep[];
}

const DISMISS_SESSION_KEY = "lockin_install_dismissed";

export function detectInstallPlatform(userAgent: string, maxTouchPoints = 0): InstallPlatform {
  const ua = userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return "ios";
  // iPadOS 13+ reports Macintosh in the UA string with multiple touch points
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

export function detectIosBrowser(userAgent: string): "safari" | "chrome" | "other" {
  const ua = userAgent || "";
  if (/CriOS/i.test(ua)) return "chrome";
  if (/FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)) return "other";
  if (/Safari/i.test(ua) && !/Chrome|Chromium/i.test(ua)) return "safari";
  return "other";
}

export function isInAppBrowser(userAgent: string): boolean {
  const ua = userAgent || "";
  return /FBAN|FBAV|Instagram|Twitter|Snapchat|TikTok|BytedanceWebview|MicroMessenger|Line\/|;\s*wv\)/i.test(ua);
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return true;
  try {
    if (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches
    ) {
      return true;
    }
    if ((window.navigator as unknown as { standalone?: boolean }).standalone === true) {
      return true;
    }
    if (typeof document !== "undefined" && document.referrer.startsWith("android-app://")) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function isInstallPromptDismissed(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.sessionStorage.getItem(DISMISS_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissInstallPromptForSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(DISMISS_SESSION_KEY, "1");
  } catch {
    // Ignore restricted storage contexts
  }
}

export function getInstallSteps(platform: InstallPlatform, userAgent = ""): InstallInstructions {
  const inApp = isInAppBrowser(userAgent);

  if (platform === "ios") {
    const browser = detectIosBrowser(userAgent);
    const shareLocation =
      browser === "chrome"
        ? "in the top-right address bar."
        : browser === "safari"
          ? "at the bottom of Safari."
          : "in your browser's toolbar.";

    return {
      platform: "ios",
      heading: "Add LOCKIN on iPhone / iPad",
      subheading: "Installing keeps your workouts and photos saved together in one app.",
      warning: inApp
        ? "You're viewing this inside another app. Open this page in Safari first to add it to your Home Screen."
        : undefined,
      steps: [
        {
          title: "Tap the Share button",
          detail: `Look for the square-with-arrow icon ${shareLocation}`,
          icon: "share",
        },
        {
          title: "Tap Add to Home Screen",
          detail: "Scroll down the share sheet and pick Add to Home Screen.",
          icon: "plus",
        },
        {
          title: "Confirm and open",
          detail: "Tap Add in the top corner, then launch LOCKIN from your Home Screen.",
          icon: "download",
        },
      ],
    };
  }

  if (platform === "android") {
    return {
      platform: "android",
      heading: "Install LOCKIN on Android",
      subheading: "Save it to your Home Screen for full-screen, offline gym logging.",
      warning: inApp
        ? "You're viewing this inside another app. Tap the menu and choose Open in Chrome first."
        : undefined,
      steps: [
        {
          title: "Open the browser menu",
          detail: "Tap the three-dot menu (⋮) in the top-right corner.",
          icon: "menu",
        },
        {
          title: "Tap Install app or Add to Home screen",
          detail: "Choose Install app when shown, or Add to Home screen.",
          icon: "plus",
        },
        {
          title: "Confirm and open",
          detail: "Tap Install, then launch LOCKIN from your Home Screen.",
          icon: "download",
        },
      ],
    };
  }

  return {
    platform: "desktop",
    heading: "Install LOCKIN as an app",
    subheading: "Use it in its own clean window with faster startup and offline support.",
    steps: [
      {
        title: "Open the install option",
        detail: "Click the install icon on the right side of the address bar, or open your browser menu.",
        icon: "download",
      },
      {
        title: "Save LOCKIN to your device",
        detail: "Select Install LOCKIN (or Cast, save, and share → Install page as app).",
        icon: "plus",
      },
    ],
  };
}
