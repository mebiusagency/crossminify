# CrossMinify 1.0 release qualification

## Technical acceptance

| Requirement | Evidence and scope |
| --- | --- |
| Standalone minification | Locked engines process HTML, PHP, CSS, JavaScript, JSON and SVG. Native PHP and browser tests cover mixed documents and embedded code. |
| Cross-file identifiers and dynamic paths | Automatic proofs cover supported private identifiers, nested dictionaries, PHP readers, module imports, bounded URL expressions and media companions. The three layouts exercise relocated assets and paths preserved at a public or opaque boundary. |
| Fidelity and source integrity | Browser tests check exact colors and geometry, responsive layouts and interactions. Reference fixtures check deterministic exports, SHA-256 integrity and unchanged source files. A separate local comparison covers the private project. |
| Native settings and reporting | Installed extension smoke tests exercise settings, commands, summaries and the private report. Preserve Files and explicit omission have separate behaviors. |
| Dependencies | The locked production tree is audited and its versions and notices are verified in the VSIX. Saxes 6.0.0 is a documented maintenance exception. Evaluated alternatives either accepted invalid namespace or XML inputs or rejected valid inputs supported by the current parser. Reopen the choice on an advisory or evidence of equivalent coverage. |
| Performance | Compare wall time, CPU time, peak RSS and raw, Gzip and Brotli output against 0.6.0 under the same runtime and options. Record the results privately with the reference build. |
| Four installed packages | Use the CI artifacts for the exact candidate SHA. CI checks the archive allowlist, license, icon, listing metadata, platform and publisher identity, dependency versions and bundled notices. It installs each package on desktop VS Code 1.101.0 and current stable. |

## Supported boundaries

The public README documents the supported static and finite patterns. Runtime-generated code, unresolved side effects, external consumers and path observations retain affected names where the engine cannot prove a safe rewrite. Broader inference across arbitrary callback or module effects, new exact SVG optimizer candidates and further byte reductions are research directions. Reopen qualification if a concrete regression or a missed supported pattern is demonstrated.

## Before Marketplace distribution

- [ ] Confirm the rights holder's legal identity (Thomas Mebius EI, sole proprietor trading as MEBIUS Agency), distribution rights (including records of original human contributions and third-party permissions) and the required accessible professional information (business registration, professional contact and establishment address where legally required). Keep any unnecessary private details out of the repository. Confirm applicable French-language offer, usage and warranty information. License terms are supplied in English and French.
- [ ] Confirm the Marketplace pricing classification and listing match free personal and commercial use for all users. Check that the license notice and complete terms are visible before installation on every distribution channel. Confirm the contact and separate written authorization process for engine redistribution and integration; no purchase or donation is required for ordinary use.
- [ ] Confirm the privacy notice and private security reporting contact. Establish the applicable Cyber Resilience Act scope and reporting procedure (Article 14 reporting requirements apply from 11 September 2026 where applicable; most requirements apply from 11 December 2027). Check applicable mandatory product liability rules, including implementation of Directive (EU) 2024/2853, before publication. Confirm required information for optional sponsorship payments and applicable consumer dispute-resolution information separately. No telemetry or online activation is added by this release.
- [ ] Check that the v1-foundation pull request targets main. Verify the merge tree and use a merge commit to retain branch history.
- [ ] Approve the exact candidate revision for merging. Confirm all four checks and review the resulting main revision.
- [ ] Confirm Marketplace Trusted Publishing for publisher `mebiusagency`, repository `mebiusagency/crossminify` and workflow `publish.yml`, with no GitHub environment.
- [ ] Explicitly approve publication of version 1.0.0 at the resulting main SHA.

The publication workflow only runs from `main` after manual approval. It checks the SHA and package version, builds and installs all four licensed packages through the shared CI, and verifies the resulting archives again before publishing them with Marketplace Trusted Publishing. The publisher's OIDC permission is confined to the publishing job. Ordinary validation also checks the packaged license and metadata.
