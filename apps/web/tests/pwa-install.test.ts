import { describe, expect, it } from "vitest";
import {
  detectInstallPlatform,
  detectIosBrowser,
  getInstallSteps,
  isInAppBrowser,
} from "../src/lib/pwa-install";

describe("pwa-install helpers", () => {
  it("detects iPhone, iPad, iPadOS desktop-UA, Android, and desktop accurately", () => {
    expect(
      detectInstallPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15")
    ).toBe("ios");
    expect(detectInstallPlatform("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)")).toBe("ios");
    expect(detectInstallPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe("ios");
    expect(detectInstallPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe("desktop");
    expect(detectInstallPlatform("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131")).toBe("android");
    expect(detectInstallPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131")).toBe("desktop");
  });

  it("detects iOS browsers and in-app webviews", () => {
    const safariUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const chromeIosUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
    const instaIosUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0";
    const fbAndroidUa =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 FBAN/EMA";

    expect(detectIosBrowser(safariUa)).toBe("safari");
    expect(detectIosBrowser(chromeIosUa)).toBe("chrome");
    expect(isInAppBrowser(safariUa)).toBe(false);
    expect(isInAppBrowser(instaIosUa)).toBe(true);
    expect(isInAppBrowser(fbAndroidUa)).toBe(true);
  });

  it("returns device-specific manual install steps with in-app browser warnings", () => {
    const iosSafari = getInstallSteps(
      "ios",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1"
    );
    expect(iosSafari.steps).toHaveLength(3);
    expect(iosSafari.steps[0].detail).toContain("Safari");
    expect(iosSafari.warning).toBeUndefined();

    const iosInApp = getInstallSteps("ios", "Mozilla/5.0 (iPhone) Instagram 350.0");
    expect(iosInApp.warning).toContain("Safari");

    const android = getInstallSteps("android", "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131");
    expect(android.steps).toHaveLength(3);
    expect(android.steps[0].title).toContain("menu");
    expect(android.warning).toBeUndefined();

    const androidInApp = getInstallSteps("android", "Mozilla/5.0 (Linux; Android 14; wv) FBAV/480");
    expect(androidInApp.warning).toContain("Chrome");

    const desktop = getInstallSteps("desktop", "Mozilla/5.0 (Windows NT 10.0)");
    expect(desktop.steps.length).toBeGreaterThanOrEqual(2);
  });
});
