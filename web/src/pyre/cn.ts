// shortcut: joins classes without resolving Tailwind conflicts; swap in tailwind-merge if callers override utilities often.
export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ")
