import type { RequestDraft } from '@/features/requests/model/request'
export function fileRefs(draft: RequestDraft): string[] {
  return [
    draft.bodyDrafts.binary.fileRef,
    ...draft.bodyDrafts.multipart.rows.flatMap((row) => (row.kind === 'file' ? [row.fileRef] : [])),
  ].filter((ref): ref is string => ref !== null)
}
export function createFileRegistry() {
  const files = new Map<string, File>()
  return {
    get: (id: string) => files.get(id),
    add(file: File) {
      const id = crypto.randomUUID()
      files.set(id, file)
      return id
    },
    collect(drafts: RequestDraft[]) {
      const retained = new Set(drafts.flatMap(fileRefs))
      for (const id of files.keys()) if (!retained.has(id)) files.delete(id)
    },
    clear: () => files.clear(),
    size: () => files.size,
  }
}
