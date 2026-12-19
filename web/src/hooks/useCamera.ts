import jsQR from "jsqr"
import { useEffect, useRef, useState } from "react"

const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
export const machine = new RegExp("^https://" + label + "\\." + label + "\\.ts\\.net:8443/?$", "i")

export const pairLink = new RegExp("^https://" + label + "\\." + label + "\\.ts\\.net:8443/#pair=[0-9a-f]{64}$")

export function useCamera(setError: (message: string) => void) {
  const [scanning, setScanning] = useState(false)
  const preview = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = preview.current
    if (!scanning || !video) return
    let closed = false
    let timer: number
    let stream: MediaStream | undefined
    const stop = () => {
      closed = true
      clearInterval(timer)
      stream?.getTracks().forEach(track => track.stop())
      video.srcObject = null
      setScanning(false)
    }
    const start = async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
      if (closed) { stream.getTracks().forEach(track => track.stop()); return }
      video.srcObject = stream
      await video.play()
      if (closed) return
      const canvas = document.createElement("canvas")
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      timer = window.setInterval(() => {
        if (video.readyState < 2 || !video.videoWidth) return
        const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight))
        const w = canvas.width = Math.round(video.videoWidth * scale)
        const h = canvas.height = Math.round(video.videoHeight * scale)
        ctx.drawImage(video, 0, 0, w, h)
        const qr = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" })
        if (!qr) return
        stop()
        if (pairLink.test(qr.data)) location.assign(qr.data)
        else setError("Scan the code from Pair device in Forge.")
      }, 180)
    }
    void start().catch(() => {
      if (closed) return
      stop()
      setError("Camera unavailable. Allow camera access or enter your private link.")
    })
    const hide = () => { if (document.hidden) stop() }
    document.addEventListener("visibilitychange", hide)
    window.addEventListener("pagehide", stop)
    return () => {
      document.removeEventListener("visibilitychange", hide)
      window.removeEventListener("pagehide", stop)
      stop()
    }
  }, [scanning, setError])
  return { scanning, setScanning, preview }
}
