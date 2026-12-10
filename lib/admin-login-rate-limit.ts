import "server-only";

import { getSupabaseAdmin } from "./supabase-admin";

function numericResult(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.ceil(value)) : 0;
}

async function rateLimitRpc(name: string, identifier: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error("Admin rate limiting is not configured.");
  const result = await supabase.rpc(name, { target_identifier: identifier });
  if (result.error) throw new Error("Admin rate limiting is unavailable.");
  return numericResult(result.data);
}

export function getAdminLoginDelay(identifier: string) {
  return rateLimitRpc("get_admin_login_rate_limit", identifier);
}

export function recordAdminLoginFailure(identifier: string) {
  return rateLimitRpc("record_admin_login_failure", identifier);
}

export async function clearAdminLoginFailures(identifier: string) {
  await rateLimitRpc("clear_admin_login_failures", identifier);
}
