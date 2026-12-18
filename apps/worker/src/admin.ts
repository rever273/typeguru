import type { Store } from "./store.js";

/** an administrator is an account with the role 'admin' (user_roles, written by hand, migration 0007) */
export async function isAdmin(s: Store, userId: string): Promise<boolean> {
  return (await s.prepare("SELECT 1 AS yes FROM user_roles WHERE user_id = ?1 AND role = 'admin'", userId).first()) !== null;
}
