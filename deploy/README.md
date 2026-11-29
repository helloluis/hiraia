# Hiraia web demo — VPS deployment

Two processes run on the VPS:

1. **Model server** — `llama.cpp` serving Sailor2-3B-Chat (Q4_K_M) + the Tagalog &
   Bisaya LoRA adapters over an OpenAI-compatible API (port `8080`).
2. **Web app** — the Next.js site: landing page + the "Try the demo" card-feed lightbox,
   with SQLite persistence (port `3000`).

> **The chat UI is gone.** The authenticated thread client (`ChatInterface`, `/api/chats/*`,
> the browser-direct client-side model calls described below) and the demo chat route were
> deleted: the model is a single-turn card writer, not a conversational tutor. Everything
> model-backed now goes through the server-side `/api/demo/card` route in §5, and the browser
> never talks to :8080 directly. The `/v1/` nginx location and the "in-app server URL" note
> at the bottom are historical — nothing in the app sets one any more.

---

## 0. Get the code + adapters

```bash
git clone <repo> hiraia && cd hiraia
git lfs install && git lfs pull        # pulls the 2 adapter .gguf files (~100 MB each)
```

## 1. Start the model server

```bash
./deploy/serve-model.sh                # CPU (default). Builds llama.cpp, downloads base (~3 GB), serves :8080
# GPU VPS:  NGL=99 ./deploy/serve-model.sh
```

First run builds `llama.cpp` and downloads the base model; later runs are instant.
Sanity check from the VPS:

```bash
curl -s localhost:8080/lora-adapters     # should list id 0 (tagalog), id 1 (bisaya)
```

Leave it running (use `tmux`/`systemd`/`pm2`). On CPU expect a few tokens/sec for a 3B Q4 —
fine for a demo.

## 2. Start the web app

```bash
cd packages/web
pnpm install
pnpm build
# DB lives outside the web folder; override its path if you like:
HIRAIA_DB_PATH=/var/lib/hiraia/hiraia.db pnpm start    # serves :3000
```

## 3. Point the app at the model server

The browser must reach the model server's **public** address. Easiest: after logging in,
click the **"model offline"** chip in the header and set the URL to your VPS, e.g.
`http://YOUR_VPS_IP:8080`, then Connect. (Or bake a default at build time with
`NEXT_PUBLIC_QVAC_URL=http://YOUR_VPS_IP:8080 pnpm build`.)

Open firewall ports `3000` and `8080` (or put both behind nginx — see below).

## 4. Updating (redeploy the latest `main`)

`main` is the single source of truth. To pull the latest, rebuild the web app, and
restart it, run **one command on the VPS**:

```bash
/root/hiraia/deploy/update.sh
```

It now requires an isolated reviewed checkout whose HEAD exactly matches the authorized
GitHub ref, as described in [CHECKIN.md](CHECKIN.md). It refuses dirty/unpushed source
and never resets the working tree. Set the external review/output receipts and exact
release ref first. After preservation checks, it runs `pnpm install && pnpm build`,
restarts `pm2: hiraia-web`, and checks it returns 200. This command still needs the
existing product deployment authorization.
The model server (`pm2: hiraia-llm`) is left running; restart it with
`pm2 restart hiraia-llm` only when the model/adapters or `run-llama-server.sh` change.

## 5. Grounded web demo (server-side RAG) — the public "Try the demo" lightbox

The public demo (`/`, the lightbox) is a **faithful replica of the shipped APK's grounded
path**, served entirely server-side. There is exactly ONE model-backed route now:
`/api/demo/card`. The conversational `/api/demo/chat` route has been DELETED along with the
whole chat surface (browser demo chat, the authed thread UI, and the phone's /chat screen) —
the model is a single-turn card writer, so a card is the only thing it is asked for.

```
visitor → /api/demo/card (Next route, server-side)          — the FEED's ask box
            ├─ the browser searched the bundled ~5% card subset FIRST and missed; this is
            │    the miss path, and it is the phone's LocalEngine.answerQuery
            ├─ server/rag.ts `retrieveForCard` → the SAME three-way gate the phone runs
            │    (shared isOffDomain + the spelling probe): fact card / in-domain gap /
            │    off-domain. The two gap shapes are MODEL-FREE and never reach :8080
            └─ → llama-server :8080, shared card prompt (@hiraia/shared prompts/cards.ts),
                 buffered (not streamed) so sanitizeCardAnswer runs before the card ships
```

The card route degrades to the honest gap card at every layer — embedder down (it then
refuses to classify anything as off-domain, because without a cosine every query looks it),
generation down, retrieval down — and never returns a 5xx to the browser.

Three processes now: **hiraia-llm** (:8080, generation), **hiraia-embed** (:8090, LaBSE),
**hiraia-web** (:3005). The browser never touches :8080/:8090 for the demo — the route
proxies them (both bound to 127.0.0.1).

**Start the embedder (once):**
```bash
pm2 start /root/hiraia/deploy/run-embed-server.sh --name hiraia-embed && pm2 save
curl -s 127.0.0.1:8090/v1/embeddings -H 'Content-Type: application/json' \
  -d '{"input":"ano ang photosynthesis","model":"labse"}' | python3 -c \
  'import json,sys;e=json.load(sys.stdin)["data"][0]["embedding"];print("dims",len(e))'  # → 768
```
`run-embed-server.sh` auto-downloads `labse.Q4_K_M.gguf` from the model mirror on first
run (into the gitignored `deploy/models/`, so it survives `update.sh`). It MUST be the
**Q4_K_M** quant + **CLS** pooling — that's what the corpus vectors blob's 0.99999
query/corpus parity was verified against (see mobile `config/model.ts` EMBEDDER).

**The web route needs no env in the default layout** — it defaults to `localhost:8080`
(generation), `localhost:8090` (embed), and reads the vectors blob from
`packages/mobile/assets/rag/` (relative to the web cwd). Override with `HIRAIA_MODEL_URL`,
`HIRAIA_EMBED_URL`, `HIRAIA_RAG_DIR` if the layout changes.

**Bank ↔ vectors must match:** `server/rag.ts` attaches the int8 blob only if its fact
count equals the bank's length, and its `bankHash` the bank's hash (else it throws and stays
lexical-only). So whenever the fact bank changes, rebuild the vectors blob in the SAME
commit. A `git lfs pull` on deploy keeps the blob current.

### Ship process when a new official APK goes out (R2 era, since 2026-09-06)
The APK and the model files are served from **Cloudflare R2** (bucket `hiraia-assets`,
custom domain `https://assets.hiraia.org`). The VPS keeps only 307 redirects for the legacy
`hiraia.org/models/*` URLs (`deploy/nginx/hiraia.org.conf` is a verbatim copy of the live
site file — keep it that way) — **copying a file into `/var/www/hiraia-models/` publishes
nothing.** Cloudflare is part of every release:

1. Gate green (`finetuning/eval/harness/run-harness.sh`), build, then
   `packages/mobile/scripts/sign-apk.sh` (release cert, prints the expected hashes).
2. Publish to R2: `~/.venvs/hiraia-publish/bin/python deploy/publish-release-assets.py
   --env-file /private/path/.env.cloudflare.local --apk <signed apk>` (one-time:
   `python3 -m venv ~/.venvs/hiraia-publish && ~/.venvs/hiraia-publish/bin/pip install boto3`;
   the env file is the gitignored `.env.cloudflare.local` at the MAIN checkout's root
   (`/Users/luis/Code/hiraia/.env.cloudflare.local`) with `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` (the token enables
   the alias cache purge) — never in the repo; `--check` lists the bucket read-only). It uploads
   an immutable `models/hiraia-v<versionCode>.apk`, refreshes the `hiraia.apk` alias, verifies
   by read-back hash and public HEAD, and prints the `download.ts` block. New model/vector
   files go the same way with `--asset` (versioned filenames, immutable — never reuse a name).
3. Paste the block into `packages/web/src/config/download.ts` — `apk.url` must be the
   **versioned** URL (the alias has a 4 h edge cache), `versionCode` must match the APK
   (the in-app "Update available!" bar compares it) — push `main`, run `deploy/update.sh`
   on the VPS. The site and `/api/app/manifest` go live together.
4. Verify from outside: `curl -I` the versioned URL (200, exact bytes, `Accept-Ranges`),
   the manifest JSON, and a fresh download's sha256 + `apksigner verify` cert.
5. The web demo tracks the shipped model automatically (`run-llama-server.sh` serves the
   same GGUF the phone downloads); only a bank change needs `pm2 restart hiraia-llm`.

---

## Notes

- **Adapter selection is automatic**: the language dropdown picks the adapter
  (Tagalog → id 0, Bisaya → id 1, English → base). The request sends explicit
  `lora` scales so adapters never stack.
- **Persistence**: SQLite at `HIRAIA_DB_PATH` (default `<repo>/data/hiraia.db`, kept out of
  git). Live table: `demo_messages` (anonymous demo queries, write-only). The `users` /
  `sessions` / `chats` / `messages` tables and the `/api/auth/*` routes still exist but have
  no UI reaching them since the chat client was removed — see the open question in the app
  notes before deciding to drop them.
- **HTTPS / mixed content**: if you serve the web app over HTTPS, the model server
  must also be HTTPS (browsers block https→http). Simplest is to reverse-proxy both
  under one origin with nginx:
  ```nginx
  location /        { proxy_pass http://127.0.0.1:3000; }
  location /v1/     { proxy_pass http://127.0.0.1:8080; }
  location /health  { proxy_pass http://127.0.0.1:8080; }
  location /lora-adapters { proxy_pass http://127.0.0.1:8080; }
  ```
  then set the in-app server URL to your site origin (e.g. `https://demo.example.com`).
- Validated: mainline `llama-server` loads the mradermacher Q4_K_M base + our
  QVAC-converted adapters, and per-request adapter switching returns correct,
  language-correct, Socratic answers in both Tagalog and Bisaya on the Q4 quant.
```

## CRM API (private surface) — `deploy/crm/`

`https://hiraia.org/api/crm/` is a bearer-key-protected ingestion/read API (contacts, threads,
extracted summaries for the school pipeline; written by the MBP `harvestd` service, read by
Beaniebot). It runs on the origin as `hiraia-crm.service` on `127.0.0.1:8137` (Node + SQLite WAL,
same hardening as the telemetry collector) behind `location /api/crm/` in the hiraia.org site
file, with a daily encrypted backup (`hiraia-crm-backup.timer`, 7 daily / 4 weekly / 6 monthly,
offsite to the private R2 bucket `b11-ovh-backups` under `hiraia-crm/`). Install/update with
`deploy/crm/install.sh`; operations in `deploy/crm/README.md`; client contract in
`docs/mbp-crm-integration.md`. Not part of `update.sh` — it is deployed independently of the web.
Signed-in admins browse it as contact cards at `/admin/crm` (`deploy/vps-monitor/crm_contacts.py`,
read-only `hiraia-admin` key; needs CRM API 1.1.0 — see `deploy/vps-monitor/README.md`).
