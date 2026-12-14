export interface FileChange {
  path: string;
  // Lines on the base branch, or null for a new file.
  before: number | null;
  after: number;
}

// A diff must not push a file over the limit, or grow a file that is
// already over it.
export function oversizedFiles(changes: FileChange[], maxLines: number): string[] {
  return changes
    .filter(({ before, after }) => after > maxLines && (before === null || after > before))
    .map(({ path, before, after }) =>
      before === null
        ? `${path} is new with ${after} lines (limit ${maxLines})`
        : `${path} grew from ${before} to ${after} lines (limit ${maxLines})`,
    );
}
