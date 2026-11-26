import { db } from "@/db/client";
export async function Server() {
  setTimeout(() => {}, 1);
  return <div>{await db.count()}</div>;
}
