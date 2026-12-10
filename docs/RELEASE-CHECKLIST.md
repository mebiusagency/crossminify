# Release checklist

- [ ] Review the generic transformations and declarative contracts; add regression cases for every identified gap.
- [ ] Resolve remaining differences with the private audited reference or explicitly accept conservative skips.
- [ ] Generate and commit package-lock.json from a verified CI installation; switch CI to npm ci only.
- [ ] Linux, Windows and macOS real-engine, Chromium and actual VS Code/Nu-Minify host tests all green; PHP test on Linux.
- [ ] Smoke test the installed VSIX in CI, inspect the package, and manually test at least two unrelated websites.
- [ ] Approve the distribution license and update the manifest/README; verify dependency notices.
- [ ] Confirm extension name, author, publisher mebiusagency and logo.
- [ ] Merge reviewed release branch; make repository public only after approval.
- [ ] Configure Marketplace Trusted Publishing for the exact repository and publish.yml workflow.
- [ ] Explicitly approve and run the manual publish workflow from main.

- [ ] Autonomous candidate: validate installed packages on Windows, macOS and Linux, including native optional dependencies, and finalize target-specific or universal distribution before enabling publishing.
- [ ] Audit every embedded minifier dependency and commit the exact dependency lock.

- [ ] Verify installed target-specific VSIX artifacts on Linux, Windows and macOS. Record exact runner architectures and add missing supported architectures before claiming broader platform coverage.
