# Testing a contribution

Run from the repository root after completing [local setup](development.md).

| Command | What to inspect |
| --- | --- |
| `npm test` | Node unit and storage/manifest contracts, including Best ID normalization |
| `npm run test:browser` | Playwright DOM, layout, dynamic updates and installed-extension regression cases |
| `npm run test:preview` | Real Chromium preview rendering, live reply policy changes, media and focus |
| `npm run test:runtime` | Local loopback fixture and bundled inference execution |
| `npm run test:extension` | Unpacked Chromium MV3 service worker, visible-page detection and extension UI |
| `npm run build:detector` | Rebuild the bundled browser runtime |
| `npm run package:extension` | Verify model and tokenizer, build runtime and stage the local extension directory |

The browser script runs two test files at a time to bound the number of simultaneous browser processes. To isolate a timing failure, run its file alone with `node --test tests/runtime-performance.test.cjs`. Keep failed assertions and record the first failing case. Distinguish missing executables, denied process launches and product failures. The browser suite includes opt-in profiling cases. Report skip counts alongside pass counts.

### First fixture change

Open [the Best and reply fixtures](../tests/dcbest-replies.test.cjs). The test serves a synthetic document with Playwright routing. It loads the shared settings cache and mutation bus through [the runtime helper](../tests/helpers/content-runtime.cjs). Add a reply to the unrelated parent, switch the policy to hide, and assert the unrelated reply remains visible. Run the two engines with the command below. Check that switching back restores the original node and a directly blocked reply remains hidden.

```sh
node --test tests/dcbest-replies.test.cjs
node --test tests/dcbest-settings.test.mjs
```

Use [the installed Chromium test](../tests/dcbest-installed.test.cjs) to follow options → sync → open Best tab → exported JSON → import → browser restart. It also checks ordinary gallery access and DNR. [The installed Firefox test](../tests/dcbest-firefox-installed.test.cjs) uses a temporary add-on and a local proxy. Give each test its own profile and synthetic storage. For a manual check, use the load/reload instructions, edit the list while off, open it from the popup, then toggle it and inspect an already-open fixture. Test both reply choices, keyboard entry, removal focus, a narrow popup and long names.

Performance comparisons need the same fixture size, engine and settings. Keep cold and warm samples separate. The list workload in `tests/runtime-performance.test.cjs` checks 500 rows, title reads and style lookups. The optional `tests/backup-performance.cjs` accepts a purpose-built synthetic v8 JSON file through `DCB_BACKUP_PATH`. Inspect request counts, paint, scroll and restore alongside timings. Keep live-site scripts and personal profiles out of automated regression runs.
