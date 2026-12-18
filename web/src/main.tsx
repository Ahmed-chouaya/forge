import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource/jetbrains-mono/400.css"
import "@fontsource/jetbrains-mono/500.css"
import "@fontsource/jetbrains-mono/700.css"
import "@fontsource/silkscreen/400.css"
import "./index.css"
import { App } from "./App"

import { desktop, desktopEvents, prepare } from "./session"
import { Login } from "./views/Login"
import { Button, ErrorNote } from "./pyre"

const root = createRoot(document.getElementById("root")!)
function openApp() {
  root.render(<StrictMode><App /></StrictMode>)
  if (desktop) void desktopEvents()
}

void prepare().then((ready) => {
  if (ready) openApp()
  else root.render(<Login onDone={openApp} />)
}).catch((e) => {
  root.render(<main className="mx-auto grid max-w-md gap-4 p-6">
    <ErrorNote error={e instanceof Error ? e.message : String(e)} />
    <Button onClick={() => location.reload()}>Reload Forge</Button>
  </main>)
})
