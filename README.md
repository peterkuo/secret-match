# Secret Match

Offline, unbiased Secret Santa derangement, 1-on-1 pairing, and List A↔B matching tool powered by the browser's Web Crypto API (`crypto.getRandomValues`).

## Key Features
- **True Self-Free Secret Exchange (Derangement)**: Guarantees nobody ever draws themselves while every participant gives and receives exactly once, with optional keep-apart rules.
- **Pass-the-Device Privacy Shield**: Sealed participant envelopes with two-step identity confirmation hide the master list and disable bulk exports during live pass-around draws.
- **1-on-1 Pairs & List A↔B Matching**: Switch modes to pair a single list (with odd-trio or bye option) or match List A against List B with clean plain-text copy and UTF-8 BOM CSV export.
- **18 Languages & Portable Offline HTML**: Full localization (including RTL Arabic) and zero-network single-file HTML download.

## Verification
```bash
node tools/prepare-preview.mjs
node --test tools/verify.mjs tools/match.test.mjs
node tools/state-test.mjs
```

## License
MIT © 2026 TaiOne
