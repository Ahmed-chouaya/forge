import { useState } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource-variable/geist"
import "@fontsource/silkscreen/400.css"
import "./index.css"
import { Button, ErrorNote, FireMark, Input, MotionProvider } from "./pyre"

const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
const machine = new RegExp("^https://" + label + "\\." + label + "\\.ts\\.net:8443/?$", "i")

function Connect() {
  const [address, setAddress] = useState(document.documentElement.dataset.host ?? "")
  const [invalid, setInvalid] = useState(false)
  const connect = () => {
    if (!machine.test(address.trim())) return setInvalid(true)
    location.assign(new URL(address.trim()).origin + "/")
  }
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <form className="grid w-full max-w-sm gap-5 rounded-xl border border-line bg-surface p-6" onSubmit={event => { event.preventDefault(); connect() }}>
        <span className="flex items-center gap-2 font-display text-base uppercase"><FireMark size={18} />Forge</span>
        <h1 className="text-title font-bold">Connect to your computer</h1>
        <p className="text-muted">Turn on Tailscale on both devices. Copy the private link from Forge under App settings → Remote access.</p>
        <Input label="Private link" placeholder="https://machine.tailnet.ts.net:8443" type="text" inputMode="url" spellCheck={false} autoCapitalize="none" autoComplete="off" value={address} onChange={e => { setInvalid(false); setAddress(e.target.value) }} />
        <ErrorNote error={invalid ? "Use the full HTTPS link ending in .ts.net:8443 without a path." : document.documentElement.dataset.error ?? null} />
        <Button type="submit" lit={Boolean(address.trim())} disabled={!address.trim()}>Connect</Button>
      </form>
    </main>
  )
}

createRoot(document.getElementById("root")!).render(<MotionProvider><Connect /></MotionProvider>)
