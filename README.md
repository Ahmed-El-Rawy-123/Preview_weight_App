# Weight – P-0 candidate preview

This repository holds **only** the preview workflow and its verification scripts. It contains no application code and no data.

| Item | Detail |
| --- | --- |
| What it deploys | The exact composition `preview_sha` of `elrawy7/weight-app`, built with `PREVIEW=1`: the approved Phase 3.1 candidate plus the reviewed preview-flavour commit. Isolated storage (`weight-preview`, `weight-preview-snapshots`), caches (`weight-preview-*`) and app identity ("Weight Preview"), with a visible PREVIEW marker. |
| How it runs | Manual **Run workflow** only, with two full 40-character SHAs. It never runs on push and holds no credentials or secrets. |
| Gates before deployment | F-1 composition check; D-1 no data files; S-1…S-6 runtime checks on the compiled build in Chromium and WebKit; P-1 the production flavour keeps production names; N-1, N-2 and N-3 negative builds must fail. The deployment then waits for the owner's approval (environment `github-pages`). |
| After deployment | `hosted-checks` runs S-1…S-6 against the live preview URL in Chromium and WebKit |
| Data | Synthetic only. No personal workout records are ever committed, built or uploaded. Test reports carry no git author metadata. |
