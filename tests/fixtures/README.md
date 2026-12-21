# Reference websites

Original synthetic sites created specifically for CrossMinify, with no external code, network dependency or customer data. They are committed as real source directories and copied into fresh temporary workspaces by the tests.

- studio: three HTML pages, relative links across directories, classic script, responsive CSS, accessibility relationships, and SVG media.
- catalog: ES modules, nested JSON data, responsive layout, SVGs and interaction. Exercises private nested keys and both relocated layouts.
- php-site: complete PHP pages, shared PHP fragments, private JSON dictionary and stylesheet. Executed only by development CI.

Tests verify source immutability, deterministic file content, resource loading, interactions and selected computed styles. These are synthetic reference sites, not independent production websites. User-site beta validation remains separate.
