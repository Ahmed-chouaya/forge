"use client";
// eslint-disable-next-line no-console
// keep: allowed by config
import { useState } from "react";
import type { Row } from "@/db/types";
export function Good() {
  const [n] = useState(0);
  return <div>{n}</div>;
}
