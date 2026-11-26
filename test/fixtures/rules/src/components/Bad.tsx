"use client";
import { useEffect } from "react";
import { db } from "@/db/client";
import type { Row } from "../db/types";
// explains a hack
export function Bad() {
  useEffect(() => {
    setTimeout(() => db.ping(), 10);
  }, []);
  return <div>{/* jsx comment */}</div>;
}
