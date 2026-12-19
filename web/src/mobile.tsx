import { useCamera, pairLink, machine } from "./hooks/useCamera"
import { useState } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource-variable/geist"
import "@fontsource/silkscreen/400.css"
import "./index.css"
import { Button, ErrorNote, FireMark, Input, MotionProvider } from "./pyre"

function Connect() {
  const [address, setAddress] = useState(document.documentElement.dataset.host ?? "")
  const [error, setError] = useState<string | null>(document.documentElement.dataset.error ?? null)
  const { scanning, setScanning, preview } = useCamera(setError)
  const connect = () => {
    if (pairLink.test(address.trim())) return location.assign(address.trim())
    if (!machine.test(address.trim())) return setError("Use the full HTTPS link ending in .ts.net:8443 without a path.")
    location.assign(new URL(address.trim()).origin + "/")
  }
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <form className="grid w-full max-w-sm gap-5 rounded-xl border border-line bg-surface p-6" onSubmit={event => { event.preventDefault(); connect() }}>
        <span className="flex items-center gap-2 font-display text-base uppercase"><FireMark size={18} />Forge</span>
        <h1 className="text-title font-bold">Connect to your computer</h1>
        <p className="text-muted">Turn on Tailscale on both devices. On your computer, open App settings → Remote access → Pair device.</p>
        <ErrorNote error={error} />
        {scanning ? <>
          <video ref={preview} muted playsInline aria-label="Scan a Forge pairing code" className="max-h-[50dvh] w-full rounded-xl" />
          <Button type="button" variant="secondary" onClick={() => setScanning(false)}>Cancel scan</Button>
        </> : <>
          <Button type="button" lit onClick={() => { setError(null); setScanning(true) }}>Scan QR code</Button>
          <Input label="Private link" placeholder="https://machine.tailnet.ts.net:8443" type="text" inputMode="url" spellCheck={false} autoCapitalize="none" autoComplete="off" value={address} onChange={e => { setError(null); setAddress(e.target.value) }} />
          <Button type="submit" lit={Boolean(address.trim())} disabled={!address.trim()}>Connect</Button>
        </>}
      </form>
    </main>
  )
}

createRoot(document.getElementById("root")!).render(<MotionProvider><Connect /></MotionProvider>)
