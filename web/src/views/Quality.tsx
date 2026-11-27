import { Tabs } from "../pyre"
import { href } from "../hooks/useRoute"
import { Features } from "./Features"
import { RulesDebt } from "./RulesDebt"
import type { RepoProps } from "./RepoView"

export function Quality(props: RepoProps) {
  const segment = props.item === "features" ? "features" : "rules"
  return (
    <div className="grid gap-5">
      <Tabs variant="segmented" label="Quality" active={segment} items={[{ id: "rules", label: "Rules and debt", href: href.repo(props.repo.id, "quality") }, { id: "features", label: "Features", href: href.repo(props.repo.id, "quality", "features") }]} />
      {segment === "features" ? <Features {...props} /> : <RulesDebt {...props} />}
    </div>
  )
}
