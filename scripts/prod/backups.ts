// Pure logic of the daily copy and `mise run prod:restore`: which copies exist, which to remove, which to restore.
// No file access here, so the tests can cover it; cli.ts reads the folder.

/** How many dated folders the daily copy keeps. */
export const KEEP_BACKUPS = 14;

const DATED = /^\d{4}-\d{2}-\d{2}$/;

/** The dated folders among the entries, newest first. Any other entry is not a copy and stays out. */
export function backupNames(entries: string[]): string[] {
  return entries.filter((entry) => DATED.test(entry)).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

/** The oldest dated folders beyond the newest `keep`. */
export function backupsToRemove(entries: string[], keep = KEEP_BACKUPS): string[] {
  return backupNames(entries).slice(keep);
}

/**
 * The folder to restore. A name that is not a dated folder of the copies is refused,
 * so a path such as `../state` never reaches the file commands.
 */
export function chooseBackup(entries: string[], requested: string): string {
  const found = backupNames(entries).find((name) => name === requested);
  if (found === undefined) {
    throw new Error(`no copy named "${requested}"`);
  }
  return found;
}
