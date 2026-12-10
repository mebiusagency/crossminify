# Release checklist

- [ ] Review the generic transformations and declarative contracts; add regression cases for every identified gap.
- [ ] Resolve remaining differences with the private audited reference or explicitly accept conservative skips.
- [ ] Generate and commit package-lock.json from a verified CI installation; switch CI to npm ci only.
- [ ] Linux and Windows real-engine tests, Chromium behavior tests, PHP test and actual Nu-Minify host smoke test all green.
- [ ] Inspect the packaged VSIX, install in VS Code, and test at least two unrelated websites.
- [ ] Approve the distribution license and update the manifest/README; verify dependency notices.
- [ ] Confirm extension name, author, publisher mebiusagency and logo.
- [ ] Merge reviewed release branch; make repository public only after approval.
- [ ] Configure Marketplace Trusted Publishing for the exact repository and publish.yml workflow.
- [ ] Explicitly approve and run the manual publish workflow from main.
