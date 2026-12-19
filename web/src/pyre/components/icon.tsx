const paths = {
  panel: "M3 4h18v16H3z M10 4v16",
  chat: "M4 17V6q0-2 2-2h12q2 0 2 2v10q0 2-2 2H9l-5 3z M8 9h8m-8 4h5",
  plus: "M5 12h14M12 5v14",
  folder: "M2 7q0-2 2-2h6l2 3h8q2 0 2 2v8q0 2-2 2H4q-2 0-2-2z M12 11v6m-3-3h6",
  settings: "M3 6h5m5 0h8M3 12h11m5 0h2M3 18h3m5 0h10 M8 4h5v4H8z M14 10h5v4h-5z M6 16h5v4H6z",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  list: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
  glyph: "M3 3h18v18H3z M9 3v18m6-18v18M3 9h18M3 15h18",
  progress: "M5 20v-6m7 6V3m7 17V8",
  pointer: "M3 3l18 8-7 3-3 7z",
  play: "M6 4q0-2 2-1l13 8q1 1 0 2L8 21q-2 1-2-1Z",
  next: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  tag: "M3 3h10l9 9-10 10-9-9z M8 8h.5",
  input: "M6 4h6M9 4v16m-3 0h6M5 8H2v8h3m8-8h9v8h-9",
  branch: "M6 4v12m0 0c0-6 12-1 12-10M9 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 4a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3h.1",
}

export type IconName = keyof typeof paths

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="17" height="17" fill={name === "play" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={paths[name]} />
    </svg>
  )
}
