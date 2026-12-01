import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';

// No model on purpose: tests use exact locators, so runs are deterministic and call no paid service.
export default {
  tests: 'test/e2e/**/*.e2e.ts',
  // One file at a time: stop-all.e2e.ts stops the whole test forge, which would hold other files' agents.
  workers: 1,
  targets: [{
    engine: web(),
    app: {
      url: 'http://127.0.0.1:0',
      // A throwaway forge with its own empty state, so tests never touch the real ~/.forge or the running app.
      // It embeds web/dist: run `npm --prefix web run build` first when the UI changed.
      command: {
        executable: 'cargo',
        args: ['run', '--release', '--quiet', '--manifest-path', 'app/Cargo.toml', '--', '--port', '{port}'],
        // FORGE_TEST_RUNTIME enables the scripted test agent (models named fake:<script>, test/e2e/fake/*.json).
        // FORGE_TEST_LEFTOVERS names the processes leftovers.e2e.ts treats as forge's own (the test forge is no systemd service).
        // FAKE_OWNER_CREDENTIAL stands for a secret in forge's own environment; verify-origin.e2e.ts proves no worker reaches it.
        // FORGE_TEST_GH and FORGE_TEST_GITHUB: release.e2e.ts's stand-in for GitHub (the fake gh and a folder of bare
        // repositories that https://github.com/ maps onto); nothing reaches real GitHub.
        env: { FORGE_HOME: new URL('.e2e/forge-home', import.meta.url).pathname, FORGE_TEST_RUNTIME: '1', FAKE_OWNER_CREDENTIAL: 'forge-e2e-canary-41d7', FORGE_TEST_LEFTOVERS: new URL('.e2e/leftovers.json', import.meta.url).pathname, FORGE_TEST_GH: new URL('test/e2e/fake-gh.mjs', import.meta.url).pathname, FORGE_TEST_GITHUB: new URL('.e2e/github', import.meta.url).pathname },
        startupTimeout: 600_000,
        log: '.e2e/logs/app.log',
      },
    },
  }],
} satisfies E2EConfig;
