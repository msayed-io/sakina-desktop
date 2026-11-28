import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { authStorage } from "./storage-service";

const PRODUCTION_SUPABASE_URL = "https://vmidpocwksqdvsyrvcog.supabase.co";
const configuredSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const isPlaceholderUrl = !configuredSupabaseUrl || /your-project|replace[-_ ]?me/i.test(configuredSupabaseUrl);
const supabaseUrl = isPlaceholderUrl ? PRODUCTION_SUPABASE_URL : configuredSupabaseUrl;
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
const isDesktopRuntime =
  typeof window !== "undefined" && Boolean((window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"]);
/* Windows OAuth token exchange must use the legacy public anon key. The current
   publishable key is valid for the project, but released desktop builds have
   returned 401 at /auth/v1/token while Android and the web flow remain healthy. */
const supabaseKey = isDesktopRuntime ? anonKey ?? publishableKey : publishableKey ?? anonKey;

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (client) return client;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.",
    );
  }

  client = createClient(supabaseUrl, supabaseKey, {
    auth: {
      storage: authStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });

  return client;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabaseKey);
}

export { supabaseUrl, supabaseKey };
