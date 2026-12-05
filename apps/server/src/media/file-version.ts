/** The size and modification time that identify one version of a media file on disk. */
export type FileVersion = {
  sizeBytes: number
  modifiedAt: Date
}

/** Whether two file snapshots have the exact same byte length and mtime. */
export function sameFile(a: FileVersion, b: FileVersion): boolean {
  return (
    a.sizeBytes === b.sizeBytes &&
    a.modifiedAt.getTime() === b.modifiedAt.getTime()
  )
}
