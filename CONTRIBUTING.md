# Contributing to CrossMinify

```sh
npm ci
npm run test:unit
npm run test:integration
npm run package
```

GitHub Actions runs unit tests and real-engine integration tests on Linux, Windows and macOS, with Chromium behavior tests and standalone VS Code host smoke tests on all three platforms, plus PHP tests on Linux, and produces a VSIX artifact. The publishing workflow is manual, requires a locked dependency tree, an approved license, the exact version, and explicit release approval.


The [CrossMinify Proprietary License](LICENSE) governs the source. These instructions are for authorized contributors. Use a separate branch for changes. Preserve existing behavior and add regression tests for every fix. Do not publish without explicit approval.

Issues and suggestions are welcome. Before accepting external source-code or documentation contributions, MEBIUS Agency will obtain a separate written authorization covering the rights required to maintain and distribute those contributions, including any separately agreed licensing terms. A contribution does not by itself transfer ownership to MEBIUS Agency. Do not submit confidential client material or third-party code you are not entitled to contribute.

The CI package stage creates a platform-targeted VSIX on each tested runner, using the same dependency lock, and installs that exact VSIX in an isolated VS Code profile before uploading it. Use the artifact matching your operating system and CPU architecture. Do not treat a Linux package as a universal build.

The committed dependency lock was captured from the validated Linux CI install, verified byte-for-byte against its SHA-256, and checked against the manifest. All future CI installs use `npm ci`.
