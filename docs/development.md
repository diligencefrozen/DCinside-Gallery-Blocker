# Local development

**Load an existing checkout.** Use a fresh browser profile. The repository includes the model and inference runtime. Select the directory containing the root `manifest.json`.

- Chrome 121 or newer. Open `chrome://extensions`, enable developer mode, choose **Load unpacked**, then select the directory. After editing, click the extension's reload button and refresh the fixture tab. Inspect the service worker for background errors.
- Firefox 140 or newer. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `manifest.json`. Click **Reload** after editing, then refresh the tab. **Inspect** opens background logs. Reinstall the temporary add-on after restarting Firefox.

**Set up the tests.** From the repository root, use Git, Node with npm and pnpm. The Windows development environment used Node 26.13.1 and pnpm 11.25.0. These commands work from PowerShell. On a system that blocks the npm PowerShell shim, use `npm.cmd` for the same npm commands.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox
npm test
node --test tests/dcbest-replies.test.cjs
```

The lockfile selects Playwright 1.62.1. Install its matching browsers even if Chrome or Firefox is already installed. On Linux, Playwright's `install --with-deps chromium firefox` also prepares system libraries and can require administrator access. macOS and Linux commands have not been exercised for this change. Windows paths in executable overrides must point to a binary for the correct engine.

**Troubleshooting.** If an executable is missing, run the browser install command as the same user that runs the tests. If the pnpm build policy fails, check the pinned packages and the explicit settings in `pnpm-workspace.yaml`. The detector build runs the esbuild binary. The checked-in browser runtime works with the protobufjs install hook disabled. For a local package, run `npm run package:extension` and load `dist/DCinside-Gallery-Blocker/`. A checksum failure names the asset in the packaging output. [Model and packaging details](reading-and-detection.md)

Continue with the [test commands and fixture exercise](testing.md).
