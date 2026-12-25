/** The folders that got the last moves of a person on this device. */

const kept = 8;
const shown = 3;
/** A shorter tree shows all its folders at once, so it needs no such rows. */
const showFrom = 8;

/** The list after one more move, the newest first. The top level is no folder. */
export function withRecentFolder(
  recent: readonly string[],
  folder: string,
): readonly string[] {
  return folder === ''
    ? recent
    : [folder, ...recent.filter((other) => other !== folder)].slice(0, kept);
}

/** The rows to offer: folders that exist and that the move can go to. */
export function recentFolders(
  recent: readonly string[],
  folders: readonly string[],
  refuses: (folder: string) => boolean,
): readonly string[] {
  if (folders.length <= showFrom) return [];
  const known = new Set(folders);
  return recent
    .filter((folder) => known.has(folder) && !refuses(folder))
    .slice(0, shown);
}
