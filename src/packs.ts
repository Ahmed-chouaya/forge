import * as tsWeb from "../packs/ts-web/pack.ts";

export const packs = { "ts-web": tsWeb };

export function getPack(name: string) {
  const pack = packs[name as keyof typeof packs];
  if (!pack) throw new Error(`unknown pack ${name} (available: ${Object.keys(packs).join(", ")})`);
  return pack;
}
