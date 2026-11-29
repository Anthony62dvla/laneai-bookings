import { supabase } from "./supabase";

// POST to our own server. With auth: true, sends the logged-in user's token.
export async function api(path, body = {}, { auth = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) { const { data } = await supabase.auth.getSession(); if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`; }
  try {
    const r = await fetch(path, { method: "POST", headers, body: JSON.stringify(body) });
    return await r.json().catch(() => ({ error: "Something went wrong. Please try again." }));
  } catch { return { error: "Can't reach the server. Check your connection and try again." }; }
}
