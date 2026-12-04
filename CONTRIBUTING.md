# Contributing · 기여 안내

To load the extension, start with [Local development](docs/development.md). For a change to filtering, follow the [settings and rendering walkthrough](docs/architecture.md) and run the [fixture tests](docs/testing.md).

1. Fork the repository, clone your fork locally, and create a branch for one behavior change, for example `git switch -c fix/reply-ownership`.
2. Reproduce the behavior on synthetic data. A small DOM fixture, an accessibility fix, a documentation correction or a browser-specific reproduction makes a good first contribution.
3. Make the smallest change that fixes the reproduction. Keep the existing JavaScript style. Explain any dependency, permission, storage migration or additional DOM scan.
4. Run the focused test, then the regression commands. Review `git status --short`, `git diff --check` and `git diff`. Inspect new files too. Keep generated profiles and local builds outside the patch.
5. When ready to submit, push your topic branch to your fork and open a PR against the maintainer's target branch. Use the [PR template](.github/pull_request_template.md). Give the browser versions, commands, results, limitations and synthetic screenshots that let a reviewer reproduce the change.

Use invented authors, galleries, text, IDs and addresses throughout fixtures and captures. Keep cookies, personal backups, browsing records, private memos and real account identifiers out of the repository and reports. Describe sensitive security issues privately once a maintainer confirms a reporting channel.

The extension uses GPLv3. Check the notices when changing bundled third-party code or model assets. Version changes, publication, project policy and merge decisions are maintenance tasks. [License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Privacy](PRIVACY.md)
