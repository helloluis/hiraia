# Completed code54 release — do not replay

This directory records the executed November24 Science publication, including its
first verified rollback and successful recovery. These scripts contain exact owned
paths and immutable identities. They are historical transaction tools, not a generic
deployment command. See `../../docs/RELEASE-0.5.1-code54.md` for the shipped result.

App source: `baeb9fe25`. Website product source: `db18d36d1`. Evidence root:
`/data/hiraia/apk-recovery-20261123-229734b9`; the `publication-14` directory name is
historical and now contains candidate16 publication records. Exact signed binaries
and acceptance are in `app-releases-16/`.

The final recovery holds `/home/b11/.local/state/b11-deploy/hiraia.lock` through
reconciliation, alias promotion, activation and public verification. Production is
`ovh-hiraia-web.service` on b11-apps, with source `/root/hiraia/packages/web` and port3005.
It uses the existing migration-runtime guard. The preview service is stopped.

`publish-tested-release.py` ran once and rolled back after a bad legacy-URL assertion.
`publish-recovery1.py` ran once and passed. Original transaction/rollback evidence
must not be overwritten. The recovery updated only mutable aliases and reactivated
the identical checked build; it did not upload or modify immutable APKs again.
All actual website/download/manifest assertions remained in place. The pre-existing
ChromeOS legacy404 is documented, not changed or hidden.

## Retained rollback

Before any later rollback, recheck peers, actual public/live state, both alias object
identities and historical receipts. A newer release would invalidate this procedure.
Hold the shared lock for the complete operation and its verification. Preserve
`/var/lib/hiraia/`, every database, old/new hashed browser assets and immutable APKs.

The immediate previous website source, catalogs and `.next` build are retained on
b11-apps at `/var/backups/hiraia-publications/science-code54-20261124-recovery1`.
The tested activator's `rollback` mode restores that website and validates its old
manifests using only `ovh-hiraia-web.service`:

```sh
sudo ssh b11-apps python3 /var/tmp/hiraia-code54-web-20261124/activate-origin-recovery1.py rollback
```

After a known successful website rollback, `recovery1-aliases.py rollback` restores
the saved alias bytes and headers, read-backs their full hashes, purges and verifies
public headers. Run with the established `/home/b11/.venvs/hiraia-publish/bin/python`
on b11-dev under the same held lock. It only accepts known old/new identities and
refuses to overwrite an existing rollback receipt. Credentials stay in their
established environment file; never print or transfer them.

Unknown SSH/activation outcomes require reading remote activation/rollback receipts
and the live build/manifest before any continuation. Do not assume rollback or replay
a publisher. Neither rollback removes a versioned public APK, resets Git/main, changes
student data, or touches inference/Tala/Reader/nginx. Independently re-download or
rehash the relevant public artifacts and verify visible website links after rollback.

## Checks and evidence

- `app-releases-16/native-acceptance.json`: final signed-byte acceptance and limits.
- `publication-14/public-downloads/receipt.json`: full independent public downloads,
  versions, signing certificates, runtime/ABI identities and HTTP206 bytes.
- `publication-14/recovery1-immutable-recheck.json`: retained downloads rehashed and
  current immutable public ETags/range bytes unchanged during recovery.
- `publication-14/public-recovery1-web-verification.json`: both manifests and hydrated
  website downloads at393px/1280px; Tala/Windows/OTA unchanged.
- `publication-14/recovery1-transaction.json`: final successful transaction.
- `publication-14/final-origin-and-cleanup.json`: live activation and stopped preview.
- `publication-14/recovery1-review.json`: exact reviewed recovery-helper hashes.

The generic `deploy/update.sh` and old PM2/Vultr commands were not used. Website
typecheck/build passed; inherited lint errors remain, with zero new diagnostics in
the unchanged-rule comparison. All native test limits are in the release report.
