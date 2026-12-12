# Release checklist

## Verified on candidate f6afd89

- [x] Embedded minifiers and no Nu-Minify dependency.
- [x] Exact package-lock.json committed; npm ci on every platform.
- [x] Real engine, browser and VS Code host tests on Windows x64, macOS ARM64 and Linux x64; PHP on Linux.
- [x] Installed target-specific VSIX smoke tests on those three platforms (CI 48660206030).
- [x] Production dependency audit at high severity threshold.

## Required before 1.0

- [ ] Review generic transformations and contracts; close identified regressions.
- [ ] Reference-site suite with independent HTML, module and PHP structures; evaluate actual user site privately.
- [ ] Explicitly document supported and preserved cases; improve static analysis where justified.
- [ ] Verify all native settings, build report, errors and actual installed extension commands.
- [ ] Validate latest candidate on supported platforms, confirm minimum VS Code version, inspect each VSIX for unexpected content, and identify unsupported architectures.
- [ ] Manual validation of at least two unrelated websites and the private reference project; record accepted skips.
- [ ] Finalize README, metadata, icon, license and third-party notices. Obtain approval for distribution license.
- [ ] Review release branch and obtain explicit approval before merge or any visibility change.
- [ ] Configure Marketplace Trusted Publishing for the exact repository and publish workflow.
- [ ] Explicit approval for the actual publication. No automatic release on ordinary pushes.

- [ ] Record the four VSIX artifacts from the exact release candidate. CI checks the package allowlist and locked production versions, then installs and exercises each artifact on VS Code 1.101.0 and the current stable host.

## Remaining analysis work

- Propagate values and side-effect evidence through general local module graphs and interacting classic scripts. Declaration-only module chains, named reexports, and bounded immutable strings shared by parser-ordered classic scripts have coverage.
- Extend atomic relocation to related runtime basenames across multiple media sources and consumers. Finite conditional URLs, complete finite fetch directories and a bounded one-media-and-companion relationship have coverage in all layouts.
- Extend automatic dictionary analysis across interacting readers and PHP templates. Static markup partials with bounded links and images, independent readers of matching JSON files and scoped PHP arrays have coverage. Public, observable and unresolved boundaries remain preserved.
- Expand fidelity coverage for dynamically assigned text styles, numeric and layout combinations, and authored SVG commands outside the exact compactor's grammar. Repeat the CPU, memory and compression measurements against the baseline using the same profile.
