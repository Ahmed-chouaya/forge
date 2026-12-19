import { StrictMode, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource-variable/geist"
import "@fontsource/jetbrains-mono/400.css"
import "@fontsource/jetbrains-mono/500.css"
import "@fontsource/jetbrains-mono/700.css"
import "@fontsource/silkscreen/400.css"
import "./index.css"
import { App } from "./App"

import { desktop, desktopEvents, prepare, directMedia } from "./session"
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

void prepare().then((ready) => {
  if (ready) openApp()
  else render(<Login onDone={openApp} />)
}).catch((e) => {
  render(<main className="mx-auto grid max-w-md gap-4 p-6">
    <ErrorNote error={e instanceof Error ? e.message : String(e)} />
    <Button onClick={() => location.reload()}>Reload Forge</Button>
  </main>)
})
