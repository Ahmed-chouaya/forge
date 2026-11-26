import { useEffect } from "react";
export function useSync(f: () => void) {
  useEffect(f, [f]);
}
