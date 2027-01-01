/**
 * @file dev-404-and-sass-clean.test.ts
 * @description Regression test suite guarding against recurring dev 404 route-discovery misses,
 *              unscoped admin 404 fallbacks, RootLayout SSR bailouts, and Dart Sass deprecation regressions.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as sass from 'sass';

const ROOT_DIR = process.cwd();

function collectScssFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectScssFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.scss')) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Dev Cache Safety, Admin 404 Boundaries & Zero-Warning Sass', () => {
  describe('1. Zero-Warning Dart Sass Compilation', () => {
    it('confirms zero .scss files under src/ contain @import or lighten()', () => {
      const scssFiles = collectScssFiles(path.join(ROOT_DIR, 'src'));
      assert.ok(scssFiles.length > 0, 'Expected .scss files under src/');

      for (const filePath of scssFiles) {
        const rel = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
        const content = fs.readFileSync(filePath, 'utf8');
        assert.equal(
          /@import\s/.test(content),
          false,
          `${rel} must use @use/@forward instead of deprecated @import`
        );
        assert.equal(
          /\blighten\s*\(/.test(content),
          false,
          `${rel} must use color.adjust(...) instead of deprecated lighten()`
        );
      }
    });

    it('compiles every .scss entrypoint under src/ via Dart Sass with 0 deprecation warnings', () => {
      const scssFiles = collectScssFiles(path.join(ROOT_DIR, 'src')).filter(
        (f) => !path.basename(f).startsWith('_')
      );
      const warnings: Array<{ file: string; message: string }> = [];

      for (const filePath of scssFiles) {
        const rel = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
        sass.compile(filePath, {
          logger: {
            warn(message) {
              warnings.push({ file: rel, message });
            },
          },
        });
      }

      assert.deepEqual(
        warnings,
        [],
        `Expected 0 Sass deprecation warnings, saw: ${JSON.stringify(warnings.slice(0, 5))}`
      );
    });

    it('confirms next.config.ts no longer injects sassOptions.additionalData', () => {
      const nextConfig = fs.readFileSync(path.join(ROOT_DIR, 'next.config.ts'), 'utf8');
      assert.equal(
        nextConfig.includes('additionalData'),
        false,
        'next.config.ts must not prepend sassOptions.additionalData into every stylesheet'
      );
    });
  });

  describe('2. Admin 404 Catch-All Boundary & RootLayout SSR Integrity', () => {
    it('routes unmatched /admin/(workspace)/* paths into WorkspaceNotFound instead of RootNotFound', () => {
      const catchAllPath = path.join(
        ROOT_DIR,
        'src/app/admin/(workspace)/[...not-found]/page.tsx'
      );
      assert.equal(fs.existsSync(catchAllPath), true, '[...not-found]/page.tsx must exist');
      const code = fs.readFileSync(catchAllPath, 'utf8');
      assert.ok(code.includes('notFound()'), 'Catch-all route must invoke notFound()');

      const workspaceNotFound = fs.readFileSync(
        path.join(ROOT_DIR, 'src/app/admin/(workspace)/not-found.tsx'),
        'utf8'
      );
      assert.ok(workspaceNotFound.includes("flex: '1 1 auto'"));
      assert.ok(workspaceNotFound.includes("minHeight: '60vh'"));
      assert.ok(workspaceNotFound.includes("display: 'flex'"));
    });

    it('ensures SmoothScrollGate never wraps children in dynamic(ssr: false)', () => {
      const gateCode = fs.readFileSync(
        path.join(ROOT_DIR, 'src/app/components/SmoothScrollProvider/SmoothScrollGate.tsx'),
        'utf8'
      );
      assert.equal(
        /<SmoothScroll[A-Za-z]*>\{children\}<\/SmoothScroll[A-Za-z]*>/.test(gateCode),
        false,
        'SmoothScrollGate must render {children} directly in SSR instead of wrapping inside dynamic(ssr: false)'
      );
      assert.ok(gateCode.includes('{children}'));
    });

    it('guards ChatPodBoundary against /_not-found renders', () => {
      const chatBoundary = fs.readFileSync(
        path.join(ROOT_DIR, 'src/app/chat-pod/ChatPodBoundary.tsx'),
        'utf8'
      );
      assert.ok(chatBoundary.includes('_not-found'));
    });
  });

  describe('3. Safe Dev Startup Cache Orchestration', () => {
    it('wires package.json dev script through scripts/dev-launcher.js with port, Playwright CLI, and NEXT_DIST_DIR traversal guards', async () => {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')
      ) as { scripts: Record<string, string> };
      assert.equal(pkg.scripts.dev, 'node scripts/dev-launcher.js');

      const launcher = fs.readFileSync(
        path.join(ROOT_DIR, 'scripts/dev-launcher.js'),
        'utf8'
      );
      assert.ok(launcher.includes('probeListeningPidsOnPort'));
      assert.ok(launcher.includes('cleanDevCache'));
      assert.ok(launcher.includes("'--webpack'") || launcher.includes('"--webpack"'));

      const launcherMod = (await import('../../scripts/dev-launcher.js')) as {
        resolveValidatedDistDir: (
          rootDir?: string,
          rawCandidate?: string
        ) => { distRel: string; devDir: string; isDefault: boolean };
        resolveDevPort: (
          argv?: string[],
          envPort?: string
        ) => { port: number; hasPortFlag: boolean };
        buildNextDevArgs: (
          extraArgs: string[],
          port: number,
          hasPortFlag: boolean
        ) => string[];
      };

      assert.equal(launcherMod.resolveValidatedDistDir(ROOT_DIR, './.next').isDefault, true);
      assert.equal(launcherMod.resolveValidatedDistDir(ROOT_DIR, '.next-e2e').distRel, '.next-e2e');
      assert.throws(() => launcherMod.resolveValidatedDistDir(ROOT_DIR, '../outside'));
      assert.throws(() => launcherMod.resolveValidatedDistDir(ROOT_DIR, '.'));
      assert.throws(() => launcherMod.resolveValidatedDistDir(ROOT_DIR, 'C:\\evil'));

      assert.deepEqual(launcherMod.resolveDevPort([]), { port: 3004, hasPortFlag: false });
      assert.deepEqual(launcherMod.resolveDevPort([], '5050'), { port: 5050, hasPortFlag: false });

      const pwPort = launcherMod.resolveDevPort(['--hostname', '127.0.0.1', '--port', '3011']);
      assert.deepEqual(pwPort, { port: 3011, hasPortFlag: true });
      assert.deepEqual(
        launcherMod.buildNextDevArgs(['--hostname', '127.0.0.1', '--port', '3011'], 3011, true),
        ['dev', '--webpack', '--hostname', '127.0.0.1', '--port', '3011']
      );
      assert.throws(() => launcherMod.resolveDevPort([], 'abc'));
      assert.throws(() => launcherMod.resolveDevPort([], '70000'));
    });
  });
});
