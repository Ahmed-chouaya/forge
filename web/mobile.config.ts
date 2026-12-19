import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { mkdirSync, writeFileSync } from "node:fs"

export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [react(), tailwindcss(), {
    name: "forge-mobile-shell",
    enforce: "post",
    generateBundle(_, bundle) {
      const files = Object.values(bundle)
      const js = files.find(f => f.type === "chunk")
      const css = files.find(f => f.fileName.endsWith(".css"))
      if (!js || css?.type !== "asset") throw Error("Incomplete mobile build")
      const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forge</title><style>' +
        css.source + '</style></head><body><div id="root"></div><script>' + js.code.replace(/<\/script/gi, "<\\/script") + '</script></body></html>'
      mkdirSync("dist", { recursive: true })
      writeFileSync("dist/mobile.html", html)
    },
  }],
  build: { write: false, lib: { entry: "src/mobile.tsx", name: "ForgeConnect", formats: ["iife"] } },
})
