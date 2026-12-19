import { StrictMode, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource-variable/geist"
import "@fontsource/jetbrains-mono/400.css"
import "@fontsource/jetbrains-mono/500.css"
import "@fontsource/jetbrains-mono/700.css"
import "@fontsource/silkscreen/400.css"
import "./index.css"
import { App } from "./App"

import { desktop, desktopEvents, prepare, directMedia, pairDevice, remote, mobileApp, changeHost } from "./session"
import { Login } from "./views/Login"
import { NativePreview } from "./ui/NativePreview"
import { Button, ErrorNote, MotionProvider } from "./pyre"

const root = createRoot(document.getElementById("root")!)
function render(page: ReactNode) {
  root.render(<StrictMode><MotionProvider>{page}</MotionProvider></StrictMode>)
}

function openApp() {
  render(<><App />{directMedia && <NativePreview />}</>)
  if (desktop) void desktopEvents()
}

const pairing = () => remote && location.hash.startsWith("#pair=")
const code = pairing() ? location.hash.slice(6) : null
if (code !== null) history.replaceState(null, "", "/")
window.addEventListener("hashchange", () => { if (pairing()) location.reload() })

void prepare().then(async (ready) => {
  if (code !== null) {
    try {
      await pairDevice(code)
      if (mobileApp) location.assign("forge-setup://paired")
      return openApp()
    } catch {
      if (ready) return render(<main className="mx-auto grid max-w-md gap-4 p-6">
        <ErrorNote error="Pairing failed. Scan a new code or continue with your existing sign-in." />
        {mobileApp && <Button onClick={changeHost}>Scan a new code</Button>}
        <Button variant="secondary" onClick={openApp}>Continue with existing sign-in</Button>
      </main>)
      return render(<Login onDone={() => {
        if (mobileApp) location.assign("forge-setup://paired")
        openApp()
      }} initialError="Pairing failed. Scan a new code or use your password." />)
    }
  }
  if (ready) openApp()
  else render(<Login onDone={openApp} />)
}).catch((e) => {
  render(<main className="mx-auto grid max-w-md gap-4 p-6">
    <ErrorNote error={e instanceof Error ? e.message : String(e)} />
    <Button onClick={() => location.reload()}>Reload Forge</Button>
  </main>)
})
