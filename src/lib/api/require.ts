import { redirect } from "next/navigation";
import type { CurrentUser } from "./types";
import { getCurrentUser } from "./server";

/** For pages that only make sense signed in (a trip's pages): a visitor goes to the home page. */
export async function requireCurrentUser(): Promise<CurrentUser> {
  const me = await getCurrentUser();
  if (!me) redirect("/");
  return me;
}
