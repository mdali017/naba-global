/** What can go wrong with a backup or a restore. The web app has a sentence for each. */
export type BackupProblem =
  /** The server stopped in the middle of it. */
  | "INTERRUPTED"
  | "NO_SPACE"
  /** The folder for backups cannot be used. */
  | "NO_ACCESS"
  | "FILE_MISSING"
  /** Not the file that was written: damaged, or changed by someone. */
  | "FILE_CHANGED"
  /** Made with another BACKUP_KEY. */
  | "OTHER_KEY"
  /** Made by a newer version of the software. */
  | "OTHER_VERSION"
  /** What was written or restored is not the same as what was read. */
  | "NOT_THE_SAME"
  | "OTHER";

export class BackupError extends Error {
  constructor(
    readonly problem: BackupProblem,
    message: string,
  ) {
    super(message);
    this.name = "BackupError";
  }
}

const systemProblems: Record<string, BackupProblem> = {
  ENOSPC: "NO_SPACE",
  EDQUOT: "NO_SPACE",
  EACCES: "NO_ACCESS",
  EPERM: "NO_ACCESS",
  EROFS: "NO_ACCESS",
  ENOTDIR: "NO_ACCESS",
  EEXIST: "NO_ACCESS",
  ENOENT: "FILE_MISSING",
};

export function problemOf(error: unknown): BackupProblem {
  if (error instanceof BackupError) return error.problem;
  const { code } = (error ?? {}) as { code?: string };
  return (code && systemProblems[code]) || "OTHER";
}
