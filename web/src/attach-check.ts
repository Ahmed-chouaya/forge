export const ATTACH_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "pdf", "txt", "md", "csv", "json", "log"]
export const ATTACH_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.md,.csv,.json,.log"
export const ATTACH_MAX_BYTES = 15 * 1024 * 1024

export function checkFile(file: { name: string; size: number }): string | null {
  const name = file.name || "pasted.png"
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
  if (!ATTACH_EXTENSIONS.includes(ext)) return "Not attached: use images, PDF or text"
  if (file.size === 0) return "Not attached: the file is empty"
  if (file.size > ATTACH_MAX_BYTES) return "Not attached: larger than 15 MB"
  return null
}
