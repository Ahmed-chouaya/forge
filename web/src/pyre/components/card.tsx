import type { HTMLAttributes, ReactNode } from "react"
import { cn } from "../cn"

type Props = Omit<HTMLAttributes<HTMLDivElement>, "title"> & { title?: ReactNode; action?: ReactNode }

export function Card({ title, action, className, children, flush, ...props }: Props & { flush?: boolean }) {
  return (
    <div className={cn("border border-line bg-surface", className)} {...props}>
      {title && (
        <div className="flex h-10 items-center justify-between gap-3 border-b border-line px-4">
          <h3 className="text-xs font-bold text-ink uppercase">{title}</h3>
          {action}
        </div>
      )}
      <div className={flush ? "grid" : "grid gap-4 p-4"}>{children}</div>
    </div>
  )
}
