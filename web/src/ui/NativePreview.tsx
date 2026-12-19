import { Dialog, ErrorNote } from "../pyre"
import { usePreview } from "../hooks/useMedia"

export function NativePreview() {
  const { item, close } = usePreview()
  return <Dialog title={item?.name} open={Boolean(item)} onClose={close}>
    <ErrorNote error={item?.error} />
    {item?.image ? <img src={item.image} alt={item.name} /> : <pre className="whitespace-pre-wrap break-words">{item?.text ?? (item?.error ? "" : "Opening…")}</pre>}
  </Dialog>
}
