import { useState } from "react"
import { Button, ErrorNote, FireMark, Input } from "../pyre"
import { post } from "../api"
import { signIn, mobileApp, changeHost } from "../session"

export function Login({ onDone, initialError }: { onDone: () => void; initialError?: string }) {
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(initialError ?? null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await post<{ token: string }>("/api/login", { password })
      await signIn(result.token)
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <form className="grid w-full max-w-sm gap-5 rounded-xl border border-line bg-surface p-6" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <span className="flex items-center gap-2 font-display text-base uppercase"><FireMark size={18} />Forge</span>
        <p className="text-muted">This device is not on the forge machine. Enter the remote access password.</p>
        <Input label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        <ErrorNote error={error} />
        <Button type="submit" lit={!busy && Boolean(password)} disabled={busy || !password}>{busy ? "Checking…" : "Sign in"}</Button>
        {mobileApp && <Button type="button" variant="ghost" onClick={changeHost}>Scan code or change computer</Button>}
      </form>
    </main>
  )
}
