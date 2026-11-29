import { createClient } from "@supabase/supabase-js";

// Config is served at runtime by the container (/config.js), so the same image works in any environment.
const cfg = window.__CONFIG__ || {};
export const configured = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);
export const supabase = configured
  ? createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true } })
  : null;

export function errText(e) {
  const m = (e && (e.message || e.error_description)) || String(e || "Something went wrong");
  return m.replace(/^.*?ERROR:\s*/i, "");
}
