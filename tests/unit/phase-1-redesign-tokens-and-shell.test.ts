/**
 * @file tests/unit/phase-1-redesign-tokens-and-shell.test.ts
 * @description Dedicated Unit Test Suite for Phase 1:
 *              Typography Bindings, Master Light Tokens, Anti-Slop Cleansing & Shell Isolation.
 *              Strictly adheres to node:test and node:assert/strict standards.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import { NAVIGATION_GROUPS } from "../../src/app/admin/components/layout/navigationConfig";

/**
 * Computes the relative luminance of an sRGB color per WCAG 2.1 specifications.
 */
function getLuminance(hex: string): number {
  const cleanHex = hex.replace("#", "");
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;

  const a = [r, g, b].map((v) => {
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });

  return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
}

/**
 * Computes the contrast ratio between two hex colors per WCAG 2.1 specifications.
 */
function getContrastRatio(hex1: string, hex2: string): number {
  const lum1 = getLuminance(hex1);
  const lum2 = getLuminance(hex2);
  const brightest = Math.max(lum1, lum2);
  const darkest = Math.min(lum1, lum2);
  return (brightest + 0.05) / (darkest + 0.05);
}

describe("Phase 1 Redesign: Typography, Master Tokens & Workspace Shell Suite", () => {
  describe("1. Next.js Local Font Bindings (Messina Family)", () => {
    const fontsSourcePath = path.resolve(
      process.cwd(),
      "src/app/admin/fonts.ts",
    );

    it("verifies fonts.ts exports adminSans with CSS variable --font-admin-sans", () => {
      assert.strictEqual(fs.existsSync(fontsSourcePath), true);
      const content = fs.readFileSync(fontsSourcePath, "utf8");
      assert.ok(content.includes("export const adminSans = localFont("));
      assert.ok(content.includes("variable: '--font-admin-sans'"));
      assert.ok(content.includes("display: 'swap'"));
    });

    it("verifies fonts.ts exports adminButtonFont with CSS variable --font-admin-button", () => {
      const content = fs.readFileSync(fontsSourcePath, "utf8");
      assert.ok(content.includes("export const adminButtonFont = localFont("));
      assert.ok(content.includes("variable: '--font-admin-button'"));
      assert.ok(content.includes("display: 'swap'"));
    });

    it("verifies fonts.ts exports adminMono with CSS variable --font-admin-mono", () => {
      const content = fs.readFileSync(fontsSourcePath, "utf8");
      assert.ok(content.includes("export const adminMono = localFont("));
      assert.ok(content.includes("variable: '--font-admin-mono'"));
      assert.ok(content.includes("display: 'swap'"));
    });

    it("verifies physical existence of all configured font files on disk", () => {
      const publicFontsDir = path.resolve(process.cwd(), "public/fonts");

      const requiredFiles = [
        "MessinaSans/MessinaSans-Light.ttf",
        "MessinaSans/MessinaSans-Book.ttf",
        "MessinaSans/MessinaSans-Regular.ttf",
        "MessinaSans/MessinaSans-SemiBold.ttf",
        "MessinaSans/MessinaSans-Bold.ttf",
        "MessinaSans/MessinaSans-Black.ttf",
        "MessinaSansBook/MessinaSansMono-Book.ttf",
        "MessinaSansBook/MessinaSansMono-Regular.ttf",
        "MessinaSansBook/MessinaSansMono-SemiBold.ttf",
        "MessinaSansBook/MessinaSansMono-Bold.ttf",
      ];

      for (const relPath of requiredFiles) {
        const fullPath = path.join(publicFontsDir, relPath);
        assert.strictEqual(
          fs.existsSync(fullPath),
          true,
          `Font file missing from repository: ${relPath}`,
        );
      }
    });
  });

  describe("2. Master Design Token Scoping & CSS Custom Properties", () => {
    const tokensScssPath = path.resolve(
      process.cwd(),
      "src/app/admin/styles/tokens.scss",
    );

    it('verifies tokens.scss exists and is strictly scoped to [data-admin-root="true"]', () => {
      assert.strictEqual(fs.existsSync(tokensScssPath), true);
      const content = fs.readFileSync(tokensScssPath, "utf8");
      assert.ok(content.includes('[data-admin-root="true"]'));
      assert.strictEqual(content.includes(":root {"), false);
    });

    it("declares all core palette tokens in tokens.scss", () => {
      const content = fs.readFileSync(tokensScssPath, "utf8");
      assert.ok(content.includes("--admin-canvas-bg: #fbfbfa"));
      assert.ok(content.includes("--admin-card-bg: #ffffff"));
      assert.ok(content.includes("--admin-text-primary: #111111"));
      assert.ok(content.includes("--admin-text-secondary: #454542"));
      assert.ok(content.includes("--admin-accent-brand: #ea002a"));
      assert.ok(content.includes("--admin-border-strong: #111111"));
      assert.ok(content.includes("--admin-radius-pill: 9999px"));
    });

    it("declares the Accordion button mixins in mixins.scss and forwards them in tokens.scss", () => {
      const tokensContent = fs.readFileSync(tokensScssPath, "utf8");
      assert.match(tokensContent, /@forward ['"]\.\/mixins['"];/);

      const mixinsScssPath = path.resolve(
        process.cwd(),
        "src/app/admin/styles/mixins.scss",
      );
      assert.strictEqual(fs.existsSync(mixinsScssPath), true);
      const mixinsContent = fs.readFileSync(mixinsScssPath, "utf8");
      assert.ok(mixinsContent.includes("@mixin accordionPillPrimary"));
      assert.ok(mixinsContent.includes("@mixin accordionPillSecondary"));
    });
  });

  describe("3. WCAG AAA Contrast Ratio Engine & Invariants", () => {
    it("verifies #1f242f on #ffffff exceeds WCAG AAA standard (>= 7:1)", () => {
      const ratio = getContrastRatio("#1f242f", "#ffffff");
      assert.ok(ratio >= 7, `Expected contrast >= 7, got ${ratio}`);
      assert.ok(Math.abs(ratio - 15.54) < 0.2);
    });

    it("verifies #525965 on #ffffff exceeds WCAG AA standard (>= 4.5:1) and AAA (>= 7:1)", () => {
      const ratio = getContrastRatio("#525965", "#ffffff");
      assert.ok(ratio >= 4.5, `Expected contrast >= 4.5, got ${ratio}`);
      assert.ok(Math.abs(ratio - 7.1) < 0.2);
    });

    it("verifies #1f242f on Lemon Yellow #eefb87 exceeds WCAG AAA standard (>= 7:1)", () => {
      const ratio = getContrastRatio("#1f242f", "#eefb87");
      assert.ok(ratio >= 7, `Expected contrast >= 7, got ${ratio}`);
      assert.ok(Math.abs(ratio - 13.92) < 0.2);
    });

    it("strictly proves that white text #ffffff on Lemon Yellow #eefb87 FAILS (< 4.5:1)", () => {
      const ratio = getContrastRatio("#ffffff", "#eefb87");
      assert.ok(ratio < 4.5, `Expected failure (< 4.5), got ${ratio}`);
      assert.ok(Math.abs(ratio - 1.12) < 0.2);
    });
  });

  describe("4. Navigation Taxonomy & Anti-Slop Cleansing", () => {
    it("keeps the overview in the primary Work group", () => {
      const todayGroup = NAVIGATION_GROUPS.find((g) => g.groupTitle === "Work");
      assert.ok(todayGroup, "Work group must exist");

      const overviewItem = todayGroup?.items.find(
        (i) => i.key === "command_center",
      );
      assert.ok(overviewItem, "command_center item must exist");
      assert.strictEqual(overviewItem?.label, "Overview");
      assert.strictEqual(overviewItem?.label.includes("Command Center"), false);
    });

    it("groups the ten canonical navigation tabs by task without changing authorization keys", () => {
      assert.deepStrictEqual(
        NAVIGATION_GROUPS.map((group) => group.groupTitle),
        ["Work", "Workspace"],
      );
      const allKeys = NAVIGATION_GROUPS.flatMap((g) =>
        g.items.map((i) => i.key),
      );
      assert.deepStrictEqual(allKeys, [
        "command_center",
        "tasks",
        "ingestion",
        "leads",
        "deals",
        "works",
        "client_hub",
        "analytics",
        "users",
        "settings",
      ]);
    });
  });

  describe("5. Public Website Isolation Guarantees", () => {
    it("verifies public fonts.ts only imports Graphik and zero admin fonts", () => {
      const publicFontsPath = path.resolve(process.cwd(), "src/app/fonts.ts");
      const content = fs.readFileSync(publicFontsPath, "utf8");
      assert.ok(content.includes("graphik"));
      assert.strictEqual(content.includes("MessinaSans"), false);
      assert.strictEqual(content.includes("--font-admin"), false);
    });

    it("verifies public globals.scss contains zero admin tokens or overrides", () => {
      const globalsScssPath = path.resolve(
        process.cwd(),
        "src/app/globals.scss",
      );
      const content = fs.readFileSync(globalsScssPath, "utf8");
      assert.strictEqual(content.includes("--admin-canvas-bg"), false);
      assert.strictEqual(content.includes("--admin-accent-lemon"), false);
      assert.strictEqual(content.includes('[data-admin-root="true"]'), false);
    });
  });

  describe("6. Shell Accessibility, Touch Targets & CSS Module Synchronization", () => {
    it("enforces 44px minimum touch targets in mixins.scss (Rule R-03)", () => {
      const mixinsScssPath = path.resolve(
        process.cwd(),
        "src/app/admin/styles/mixins.scss",
      );
      const content = fs.readFileSync(mixinsScssPath, "utf8");
      assert.ok(content.includes("min-height: 44px;"));
      assert.strictEqual(content.includes("min-height: 42px;"), false);
      assert.strictEqual(content.includes("min-height: 36px;"), false);
      assert.strictEqual(
        content.includes("// =========================================="),
        false,
      );
    });

    it("verifies UserProfileDropdown.module.scss contains all required JSX bindings", () => {
      const dropdownScssPath = path.resolve(
        process.cwd(),
        "src/app/admin/components/layout/UserProfileDropdown.module.scss",
      );
      assert.strictEqual(fs.existsSync(dropdownScssPath), true);
      const content = fs.readFileSync(dropdownScssPath, "utf8");
      assert.ok(content.includes(".userTrigger"));
      assert.ok(content.includes(".triggerAvatar"));
      assert.ok(content.includes(".dropdownMenu"));
      assert.ok(content.includes(".userEmail"));
      assert.ok(content.includes(".identityHeader"));
      assert.ok(content.includes(".divider"));
      assert.ok(content.includes(".menuItem"));
      assert.ok(content.includes(".signOutButton"));
    });

    it("verifies AdminMobileDrawer.module.scss contains all required drawer classes", () => {
      const drawerScssPath = path.resolve(
        process.cwd(),
        "src/app/admin/components/layout/AdminMobileDrawer.module.scss",
      );
      assert.strictEqual(fs.existsSync(drawerScssPath), true);
      const content = fs.readFileSync(drawerScssPath, "utf8");
      assert.ok(content.includes(".drawer"));
      assert.ok(content.includes(".drawerOpen"));
      assert.ok(content.includes(".navItemActive"));
      assert.ok(content.includes(".drawerFooter"));
      assert.strictEqual(content.includes(".statusDot"), false);
      assert.strictEqual(content.includes(".newLeadBtn"), false);
      assert.ok(content.includes("visibility: hidden;"));
    });
  });

  describe("7. Liquid Glass Workspace Chrome (Ambient Canvas, Glass Rail, Topbar & Launcher)", () => {
    const readLayoutFile = (name: string): string =>
      fs.readFileSync(
        path.resolve(process.cwd(), "src/app/admin/components/layout", name),
        "utf8",
      );

    it("renders a fixed ambient canvas layer behind the chrome tiers in the shell", () => {
      const shellScss = readLayoutFile("admin-shell.module.scss");
      assert.ok(shellScss.includes(".ambientCanvas"));
      assert.ok(shellScss.includes("position: fixed;"));
      assert.ok(shellScss.includes("z-index: 0;"));
      assert.ok(
        shellScss.includes("pointer-events: none;"),
        "decorative wash must never intercept pointer input",
      );
      assert.ok(
        shellScss.includes("rgba(99, 102, 241, 0.04)"),
        "indigo whisper tint must stay at 4% alpha top-left",
      );
      assert.ok(
        shellScss.includes("rgba(234, 0, 42, 0.03)"),
        "brand-red whisper tint must stay at 3% alpha top-right",
      );
      const shellTsx = readLayoutFile("AdminWorkspaceShell.tsx");
      assert.ok(
        shellTsx.includes('aria-hidden="true"'),
        "ambient layer must be hidden from the accessibility tree",
      );
      assert.ok(
        shellScss.includes("@media (prefers-reduced-transparency: reduce)"),
        "ambient wash must flatten under reduced-transparency preference",
      );
    });

    it("renders the desktop rail as liquid glass with pinned geometry and opaque fallbacks", () => {
      const sidebarScss = readLayoutFile("AdminSidebar.module.scss");
      assert.ok(
        sidebarScss.includes("background: var(--admin-glass-sidebar);"),
      );
      assert.ok(
        sidebarScss.includes("backdrop-filter: blur(var(--admin-glass-blur))") &&
          sidebarScss.includes("saturate(var(--admin-glass-saturate))"),
      );
      assert.ok(
        sidebarScss.includes(
          "border-right: 1px solid var(--admin-glass-border);",
        ),
      );
      assert.ok(
        sidebarScss.includes("inset 0 1px 0 var(--admin-glass-specular)"),
        "glass rail must carry an inset specular top rim",
      );
      assert.ok(
        sidebarScss.includes("z-index: 120;"),
        "rail z-index literal stays pinned by the phase-8 regression contract",
      );
      assert.ok(
        sidebarScss.includes("rgba(255, 255, 255, 0.65)"),
        "active nav pill must be white-glass at 0.65 alpha",
      );
      assert.ok(
        sidebarScss.includes("min-height: var(--admin-row-height-compact);"),
        "nav items must render as 36px glass pills",
      );
      assert.ok(
        sidebarScss.includes("width: var(--sidebar-width, 240px)"),
        "rail geometry stays pinned at 240px/72px via the sidebar-width variable",
      );
      assert.ok(
        sidebarScss.includes(
          "@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))",
        ),
        "rail must fall back to opaque canvas when backdrop-filter is unsupported",
      );
      assert.ok(
        sidebarScss.includes("@media (prefers-reduced-transparency: reduce)"),
      );
      assert.ok(
        sidebarScss.includes("@media (prefers-reduced-motion: reduce)"),
      );
      assert.ok(
        sidebarScss.includes("--admin-glass-sidebar:") === false &&
          sidebarScss.includes("--admin-glass-blur:") === false,
        "glass tokens are consumed from tokens.scss, never redefined",
      );
    });

    it("renders the topbar as sticky liquid glass pinned at z-index 100 with fallbacks", () => {
      const headerScss = readLayoutFile("AdminHeader.module.scss");
      assert.ok(headerScss.includes("position: sticky;"));
      assert.ok(headerScss.includes("top: 0;"));
      assert.ok(
        headerScss.includes("z-index: 100;"),
        "topbar z-index literal stays pinned by the phase-8 regression contract",
      );
      assert.ok(headerScss.includes("background: var(--admin-glass-topbar);"));
      assert.ok(
        headerScss.includes(
          "backdrop-filter: blur(var(--admin-glass-blur-topbar))",
        ) &&
          headerScss.includes("saturate(var(--admin-glass-saturate-topbar))"),
      );
      assert.ok(
        headerScss.includes(
          "border-bottom: 1px solid var(--admin-glass-border);",
        ),
        "topbar edge must remain a translucent hairline",
      );
      assert.ok(
        headerScss.includes("@supports not ((backdrop-filter: blur(1px))"),
        "topbar must fall back to opaque canvas when backdrop-filter is unsupported",
      );
      assert.ok(
        headerScss.includes("@media (prefers-reduced-transparency: reduce)"),
      );
      assert.ok(headerScss.includes("min-height: 44px;"));
    });

    it("renders the ⌘K launcher dialog as light glass over a darker veil with fallbacks", () => {
      const launcherScss = readLayoutFile("WorkspaceLauncher.module.scss");
      assert.ok(
        launcherScss.includes("background: var(--admin-glass-sidebar);"),
        "dialog pane must be the lighter 0.72-white glass",
      );
      assert.ok(
        launcherScss.includes(
          "backdrop-filter: blur(var(--admin-glass-blur-topbar))",
        ),
      );
      assert.ok(
        launcherScss.includes("rgb(17 17 17 / 40%)"),
        "dialog backdrop veil must darken to 40% ink",
      );
      assert.ok(
        launcherScss.includes("border: 1px solid var(--admin-glass-border);"),
      );
      assert.ok(
        launcherScss.includes(
          "@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))",
        ),
        "dialog must fall back to opaque canvas when backdrop-filter is unsupported",
      );
      assert.ok(
        launcherScss.includes("@media (prefers-reduced-transparency: reduce)"),
      );
      assert.ok(launcherScss.includes("min-height: 44px;"));
      assert.ok(launcherScss.includes("min-height: 46px;"));
      assert.ok(launcherScss.includes("var(--admin-focus-ring)"));
    });
  });
});
