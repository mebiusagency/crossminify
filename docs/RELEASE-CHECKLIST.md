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
- [ ] Review release branch and obtain explicit approval before merge or making repository public.
- [ ] Configure Marketplace Trusted Publishing for the exact repository and publish workflow.
- [ ] Explicit approval for the actual publication. No automatic release on ordinary pushes.

- [ ] Verify the actual installed package against the minimum VS Code version on Linux; expand minimum-version coverage if platform-specific issues are found. Check packaged top-level entries against an explicit allowlist.
