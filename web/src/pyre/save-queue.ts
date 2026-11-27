export type SaveResult = (field: string, error: string | null) => void

export function createSaveQueue(onResult: SaveResult) {
  let tail: Promise<void> = Promise.resolve()
  return (field: string, task: () => Promise<unknown>, onError?: () => void): Promise<void> => {
    tail = tail.then(task).then(
      () => onResult(field, null),
      (e: unknown) => {
        onResult(field, e instanceof Error ? e.message : String(e))
        onError?.()
      },
    )
    return tail
  }
}
