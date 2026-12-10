// A guard for the falsify scripts: they rewrite `tokenmonster/client.js` in
// place, so a run that is killed between the rewrite and the restore leaves a
// mutated source behind — and nothing downstream can tell.
//
// That is not hypothetical: a `falsify_3d.mjs` run that hit a shell timeout
// left `belly = thickness * 3 * …` in the source, the artifact gate happily
// rebuilt `dist` from it, and three gates were then read as real failures for
// a day. So:
//
//   · before the first rewrite, the pristine source is copied to
//     `.falsify.orig.js` and a `.falsify.lock` marker is written;
//   · after the last restore, both go away;
//   · `run_all_gates.mjs` refuses to run while the marker exists — a suite
//     measured against a mutated source is worse than no suite.
import { copyFileSync, existsSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LOCK = fileURLToPath(new URL('../.falsify.lock', import.meta.url))
const BACKUP = fileURLToPath(new URL('../.falsify.orig.js', import.meta.url))

export const falsifyLockPath = LOCK

/** Call once, before the first rewrite. `original` is the pristine text. */
export function guardStart(original, label) {
  writeFileSync(BACKUP, original, 'utf8')
  writeFileSync(LOCK, `${label}\n`, 'utf8')
}

/** Call once, after the last restore. */
export function guardEnd() {
  for (const path of [LOCK, BACKUP]) {
    if (existsSync(path)) unlinkSync(path)
  }
}

/** Restore from the backup by hand — what the lock file tells you to do. */
export function guardRestore(target) {
  copyFileSync(BACKUP, target)
}
