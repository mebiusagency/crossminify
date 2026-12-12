# Release checklist

## Verified on candidate 2909434

- [x] Embedded minifiers and no Nu-Minify dependency.
- [x] Exact package-lock.json committed; npm ci on every platform.
- [x] Real engine, browser and installed VSIX tests on Windows x64, Linux x64, macOS Intel and macOS Apple Silicon (CI 48964207754).
- [x] Installed smoke tests on VS Code 1.101.0 and current stable. Linux also exercises PHP.
- [x] Independent static, JavaScript module and PHP reference fixtures. Coverage includes deterministic builds, browser interactions and responsive geometry.
- [x] Production dependency audit at high severity threshold.
- [x] Marketplace publisher account confirmed as MEBIUS Agency, with Publisher ID `mebiusagency` matching the extension manifest.

## Required before 1.0

- [ ] Review generic transformations and contracts; close identified regressions.
- [ ] Reference-site suite with independent HTML, module and PHP structures; evaluate actual user site privately.
- [ ] Explicitly document supported and preserved cases; improve static analysis where justified.
- [ ] Verify all native settings, build report, errors and actual installed extension commands.
- [ ] Validate latest candidate on supported platforms, confirm minimum VS Code version, inspect each VSIX for unexpected content, and identify unsupported architectures.
- [ ] Manual validation of at least two unrelated websites and the private reference project; record accepted skips.
- [ ] Confirm the distribution license and approve its inclusion in the release package. Verify the bundled production notices on all four targets.
- [ ] Review release branch and obtain explicit approval before merge or any visibility change.
- [ ] Configure Marketplace Trusted Publishing for publisher `mebiusagency`, repository `mebiusagency/crossminify` and workflow `.github/workflows/publish.yml` on `main`.
- [ ] Explicit approval for the actual publication. No automatic release on ordinary pushes.

- [ ] Record the four VSIX artifacts from the exact release candidate. CI checks the package allowlist, locked production versions and bundled notices, then installs and exercises each artifact on VS Code 1.101.0 and the current stable host.

After explicit release approval, the manual workflow requires the exact `main` commit SHA, package version and approved `LICENSE`. It calls the four-platform CI with licensing required and publishes the resulting verified files together through Marketplace Trusted Publishing. Ordinary pull requests and pushes use candidate packaging.

## Remaining analysis work

- Extend side-effect analysis to callbacks, asynchronous mutations, and mutable module exports. Local graphs with bounded top-level fetches, named reexports, and ordered classic scripts that share bounded string configuration have coverage.
- Extend atomic media relocation across scripts with interacting effects. Literal picture sources, assignments from a picture source's own `data-srcset`, isolated `<img>` alternatives and declaration-only module companions have coverage.
- Extend automatic dictionary analysis across interacting readers and PHP templates. Finite root include variants, nested literal includes, independent readers of matching JSON files and scoped PHP arrays have coverage. Public, observable and unresolved boundaries remain preserved.
- Expand fidelity coverage for dynamically assigned text styles, numeric and layout combinations, and authored SVG commands outside the exact compactor's grammar. Repeat the CPU, memory and compression measurements against the baseline using the same profile.
- Qualify a maintained replacement for the archived Saxes parser against namespace handling and exact SVG output.
