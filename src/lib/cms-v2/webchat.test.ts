import { describe, expect, it } from "vitest";
import {
  injectWebchatWidgetScript,
  isWebchatEnabledForLandingPage,
} from "./webchat";

describe("isWebchatEnabledForLandingPage", () => {
  it("returns false when config is missing or widget is disabled", () => {
    expect(isWebchatEnabledForLandingPage(null, "alpha")).toBe(false);
    expect(
      isWebchatEnabledForLandingPage(
        { is_enabled: false, show_on_landing_pages: true, landing_page_slugs: ["alpha"] },
        "alpha",
      ),
    ).toBe(false);
  });

  it("returns false when show_on_landing_pages is false or slug list is empty", () => {
    expect(
      isWebchatEnabledForLandingPage(
        { is_enabled: true, show_on_landing_pages: false, landing_page_slugs: ["alpha"] },
        "alpha",
      ),
    ).toBe(false);
    expect(
      isWebchatEnabledForLandingPage(
        { is_enabled: true, show_on_landing_pages: true, landing_page_slugs: [] },
        "alpha",
      ),
    ).toBe(false);
  });

  it("matches landing page slugs case-insensitively and supports multiple pages", () => {
    const cfg = {
      is_enabled: true,
      show_on_landing_pages: true,
      landing_page_slugs: [" Alpha ", "beta-mall"],
    };
    expect(isWebchatEnabledForLandingPage(cfg, "alpha")).toBe(true);
    expect(isWebchatEnabledForLandingPage(cfg, "BETA-MALL")).toBe(true);
    expect(isWebchatEnabledForLandingPage(cfg, "gamma")).toBe(false);
    expect(isWebchatEnabledForLandingPage(cfg, "  ")).toBe(false);
  });
});

describe("injectWebchatWidgetScript", () => {
  it("injects the widget script right before </body>", () => {
    const html = "<!doctype html><html><body><main>Hello</main></body></html>";
    const result = injectWebchatWidgetScript(html, "pk_abc123_XYZ");
    expect(result).toContain(
      '<script src="/widget.js" data-workspace="pk_abc123_XYZ" async></script>\n</body>',
    );
  });

  it("does not duplicate if /widget.js is already present", () => {
    const html =
      '<html><body><script src="https://app.example.com/widget.js" data-workspace="pk_1"></script></body></html>';
    expect(injectWebchatWidgetScript(html, "pk_2")).toBe(html);
  });

  it("sanitizes unsafe characters from publicKey and appends if no </body> exists", () => {
    const html = "<div>Fragment</div>";
    const result = injectWebchatWidgetScript(html, 'pk_123"<script>');
    expect(result).toContain('data-workspace="pk_123script"');
    expect(injectWebchatWidgetScript(html, "!!!")).toBe(html);
  });
});
