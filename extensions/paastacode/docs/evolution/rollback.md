# Rollback for the standard local architecture

Finish work in the current window before switching. Set `PAASTACODE_AURA_EVOLUTION=off` in the environment that launches `PaastaCode.cmd`. Reopen the desktop app. The broker compatibility check switches only an idle workspace broker; it preserves an active one. This hides Evolution and disables its endpoints without deleting existing data or disabling ordinary AURA. This is feature rollback only, not a tested production policy rollback.

For a wider local rollback, set `PAASTACODE_AURA=off`. This also hides Evolution and leaves local state intact.
