# Hiraia — project notes

Offline, on-device AI Science tutor for Filipino grade-school students (QVAC; Sailor2-3B + RAG,
Tagalog/Bisaya LoRA adapters bundled in the APK). Default language: Tagalog. Not-for-profit —
keep direct costs controlled. **If forced to choose, factual accuracy ranks ABOVE perfect
Tagalog/Bisaya fluency.**

## Evaluation — two instruments

There are two separate eval harnesses. Know which one you want.

### 1. Regression gate (green/red) — `finetuning/eval/harness/run-harness.sh`
The **formal pre-flight gate**. Boots a local `llama-server` (device-equivalent: base GGUF +
adapter GGUF), runs retrieval stress tests + behavioral assertions, exits non-zero on any
failure. It is green *by construction* (tuned to current model behavior).

> **Hard rule:** this gate MUST be green BEFORE building an APK or asking a human to test
> on-device. It is a formal step, not optional — run it and confirm green first.

### 2. Capability benchmark (scored 0–5) — `finetuning/eval/capability/run-capability.sh`
The **A/B instrument** for model changes (SFT rebalance, distillation). NOT a regression gate
— it's a ~100-probe, LLM-judged, 0–5 scored test deliberately seeded with hard items the
current model fails (esp. over-abstention), so improvement is a measurable delta. Expected to
score mediocre on purpose; headroom is the point.

```bash
# boot the device-equivalent LLM + collect answers (two adapter passes, tl/en then bis):
finetuning/eval/capability/run-capability.sh
SAMPLES=3 finetuning/eval/capability/run-capability.sh          # worst-of-3 per probe
ADAPTER=path/to/candidate.gguf finetuning/eval/capability/run-capability.sh   # A/B a candidate

# default judging is on the Claude SUBSCRIPTION (no API key): score the answers with a
# judging workflow → capability-scores.<tag>.json, then merge both passes into one score:
PHASE=report node_modules/.bin/tsx finetuning/eval/capability/run-capability.mts
# (or JUDGE_ENDPOINT=... for an inline local/API judge)
```

Defaults to the **bundled APK assets directly** (`packages/mobile/assets/models/*.gguf`) —
both eval harnesses reference the bundle so the "shipping" default can never drift from it.

- Design + scoring: `finetuning/eval/capability/README.md`, `rubric.md`
- Probe set: `finetuning/eval/capability/probes.json` (143 probes, 11 tiers; helpfulness-floor
  heaviest; `multi-turn` tier = scripted dialogues judged on repetition/state-tracking;
  `presentation` tier = v3 targets — illustration use/restraint, natural endings, engagement)
- Objective presentation metrics (image-tag emission/well-formedness/no-repeat, emoji, bold) are
  computed deterministically by both instruments from `finetuning/eval/presentation.mts` — the
  single source of truth; the regression gate hard-fails malformed/multiple/repeated image tags,
  emoji spam, and English persona-leak.
- It measures the **holistic** device path (retrieval + model). A retrieval miss is a real
  capability failure and is allowed to score low — see `FINDINGS.md` (e.g. F1: retrieval
  hijacks the photosynthesis probe). Fix those alongside a new-model benchmark, not before.

## Conventions (load-bearing)

- **Every release includes Android, ChromeOS AND Windows.** The shared 12-question
  exam is required in every edition. `.github/workflows/native-apps.yml` runs the
  exam/content gates, builds both APKs, then packages and tests Windows from the same
  source. Never publish a platform build that omits the exam or its saved history.
  `pnpm apk` runs the formal
  regression gate once, then prebuilds, builds, signs and verifies both platforms from
  unchanged source inputs. Only a complete `build/app-releases/<timestamp>/release.json`
  is releasable. Publish with `deploy/publish-release-assets.py --release ... --output ...`;
  the verified `platform-releases.json` drives the website and platform-specific updater.
  Do not replace this with one Gradle APK or a JS export. See `packages/mobile/BUILD.md`.
- Use the Claude **subscription**, not the API, for assisted work (incl. the benchmark judge).
- Adapters + images are **bundled in the APK** (the core offline value).
- The card inventory is **generated**: run `python3 rag/pipeline/build-cards-db.py` before
  building an APK, after changing the pool, the questions, or `cards.ts` (the builder reads
  its stop list). `build-apk.sh` refuses a stale one — see `packages/mobile/BUILD.md`.
- `RUNPOD_API_KEY` lives in `.env.local` (gitignored) — never commit it.
- `scp` uses `-P` (capital). On the default branch, branch first. Commit only when asked.
- **Never trust an LLM's ear for Cebuano, including your own.** Check words against the
  corpus (`tools/cebuano-language-audit/ceb_usage.py --bis <word>`, bodies only) or a
  dictionary. The Sept 2026 audit's own false-friend list was refuted three separate
  times. Known generator defects and the words that only LOOK wrong:
  `docs/TRANSLATION-LEXICON-DEFECTS.md`.
- Avoid heuristic intent-detection; prefer principled retrieval/grounding.

## Check-in gate (2026-11-29)

Before a major build/deploy/publish, follow `deploy/CHECKIN.md` from the repo root:
scoped source/rights/secret review and tests, commit, trigger inspection, authorized
non-force push, then fresh exact remote-ref verification. Use an isolated full release
tree for unrelated WIP; never reset/stash/blanket-add it. The check-in receipt does not
approve deployment. Preserve original source and artifact hashes, CI/build IDs and
retrieval evidence after the separately authorized operation. Core release entrypoints
fail closed on dirty/unpushed/mismatched source; newly added entrypoints must use the
same guard. Historical artifact source and current publisher source are distinct.
