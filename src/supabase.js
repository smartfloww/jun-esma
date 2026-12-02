// Server-side Supabase client, created with the SERVICE key.
// The service key stays on the server: this file is under src/ and is
// never served as a static file. It bypasses RLS, which is fine because
// the Node server is the judge of all data.

const { createClient } = require('@supabase/supabase-js');
const env = require('./env');

const supabase = createClient(env.supabaseUrl, env.supabaseServiceKey, {
  auth: { persistSession: false }
});

module.exports = supabase;
