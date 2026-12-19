import { useEffect, useState } from "react"
import { api, post } from "../api"

export type RemoteStatus = { local: boolean; enabled: boolean; available?: boolean; url?: string; pairingId?: string | null; devices?: { id: string; pairingId?: string | null; label: string; alerts: boolean; lastSeen: number }[] }

export function usePairing(setResult: (state: RemoteStatus) => void, setSaved: (message: string | null) => void, setError: (error: string | null) => void) {
  const [pairing, setPairing] = useState(false)
  const [link, setLink] = useState("")
  useEffect(() => {
    if (!pairing) return
    let closed = false
    let id = ""
    let poll: number
    const cancel = () => {
      if (!id) return
      void api("/api/remote/pair/" + id, { method: "DELETE", keepalive: true }).catch(() => {
        setError("Could not confirm cancellation. The code may still work for up to two minutes.")
      })
      id = ""
    }
    const hide = () => {
      cancel()
      setPairing(false)
    }
    window.addEventListener("pagehide", hide)
    const check = async () => {
      try {
        const state = await api<RemoteStatus>("/api/remote")
        if (closed) return
        if (state.pairingId !== id) {
          const device = state.devices?.find(d => d.pairingId === id)
          id = ""
          setResult(state)
          setPairing(false)
          if (device) setSaved("Paired " + device.label + " · " + device.id.slice(0, 6) + ". Remove this device if you don’t recognize it.")
          else setError("This code expired or was replaced. Choose Pair device to try again.")
          return
        }
      } catch {}
      if (!closed) poll = window.setTimeout(check, 1500)
    }
    const expire = window.setTimeout(() => {
      setPairing(false)
      setError("Code expired. Check signed-in devices before trying again.")
    }, 120000)
    setSaved(null)
    setError(null)
    setLink("")
    void post<{ id: string; url: string }>("/api/remote/pair", {}).then(invite => {
      id = invite.id
      if (closed) return cancel()
      setLink(invite.url)
      poll = window.setTimeout(check, 1500)
    }).catch(e => {
      if (closed) return
      setError(e instanceof Error ? e.message : String(e))
      setPairing(false)
    })
    return () => {
      window.removeEventListener("pagehide", hide)
      closed = true
      clearTimeout(expire)
      clearTimeout(poll)
      cancel()
    }
  }, [pairing, setResult, setSaved, setError])
  return { pairing, link, start: () => { setLink(""); setPairing(true) }, close: () => setPairing(false) }
}
