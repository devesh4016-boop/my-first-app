import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function readEnv(key: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_ANON_KEY'): string {
  const val = import.meta.env?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

const supabaseUrl = readEnv('VITE_SUPABASE_URL');
const supabaseAnonKey = readEnv('VITE_SUPABASE_ANON_KEY');

export function isSupabaseConfigured(): boolean {
  return (
    supabaseUrl.length > 0 &&
    supabaseAnonKey.length > 0 &&
    /^https?:\/\//i.test(supabaseUrl)
  );
}

/**
 * Shared initialized Supabase client for both Town Garage cloud saves
 * (anonymous auth + `player_saves`) and Lobby Realtime Broadcast/Presence.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 25,
        },
      },
    })
  : null;

export function getSupabaseClient(): SupabaseClient | null {
  return supabase;
}
