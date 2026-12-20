# AURA workspace checkpoints (v1)

Conversation checkpoints and workspace file checkpoints are separate. Native context restoration creates a separate conversation; it does not touch files. This module snapshots only manually selected source files and can restore one already-existing file after reviewing its exact current status.

## Local contracts

- Create an AuraCheckpoints instance with authenticated/canonical workspace and a private state directory **outside** it.
- capture({tenant,files}): all selected entries are validated before saving. Their baseline versions are read and hash-checked individually; this is not a globally atomic multi-file snapshot. Results contain names, sizes and digests only.
- list({tenant}): read-only metadata, newest first. The advisory encrypted metadata catalogue is cached against its stat identity to keep repeated Windows reads fast. If missing, only unindexed snapshots are read, in small batches. Every capture remains individually accessible by ID even if the catalogue could not be updated. No old snapshots are automatically deleted.
- preview({tenant,id}): per-file unchanged, changed, missing, stale or blocked. Only changed files that are still safe regular files can be restored. The preview digest is authenticated by this runtime and bound to the exact snapshot, file path, current contents, filesystem fingerprint and account/project. It cannot be reused after a daemon restart; request a fresh preview.
- restore({tenant,id,path,previewDigest,confirm:true}): only the selected entry which matches that preview. Write a separate pre-restore snapshot of current bytes; reopen and compare the current file, prepare/fsync a sibling temporary file and recheck both before atomic rename. No restore creates/deletes a file or affects a second path. The before-image is available as another checkpoint and may be restored with its own preview/confirmation.

## Bounds and security

One snapshot is limited to 16 selected files, 256 KiB each, 1 MiB total. Paths use project-relative names from an allowlist of source/text types. Dot paths, device names, traversal, absolute paths and alternate streams are denied. Symbolic links, Windows directory junctions, hard links and non-regular files are rejected. Only strict UTF-8 data without obvious secret patterns is accepted; the pattern guard is not a complete detector. An operator must not select files containing secrets even if they pass. There is no recursive filesystem scan and no external network call. The HTTP wrapper owns authorization and work scheduling: do not pass tenant identity from UI input, check workspace/account scope, and do not restore while an agent is actively changing files. Storage derives scope from the canonical workspace and authenticated tenant identity; Windows uses the application's existing current-user DPAPI persistence for both metadata and snapshot bytes. POSIX uses private state files and directory permissions, not disk encryption.

This implementation serializes its own workspace operations, compares before replacement and uses atomic rename for one file. It cannot take a kernel compare-and-swap lock against an unrelated local process changing the workspace at the exact same instant, and is not intended for workspaces being edited by adversarial native processes. No cross-file transaction, automatic workspace-wide rollbacks, retention deletion or recovery of deleted files are provided. A generated or external file path is never implicitly checkpointed.

Tests use disposable workspaces only: exact preview, confirmation, stale/missing and replaced target rejection, traversal and link rejection, secret/binary/size refusal, owner/project separation, pre-restore backup, and catalogue rebuild.
