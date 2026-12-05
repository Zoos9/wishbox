import { createClient } from '@supabase/supabase-js';

// These two values are public by design: the publishable key only lets a
// browser talk to the API, and every table is locked down by row-level rules.
// Set them at build time (GitHub Actions variables) or in .env.local for dev.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && key);

export const supabase = createClient(url || 'http://localhost:54321', key || 'missing', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'wishbox-auth',
  },
});
