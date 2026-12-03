// Supabase settings for the leaderboard and multiplayer rooms.
// Leave both empty to play offline (no leaderboard, no "Race friends").
//
// Find these in Supabase under Project Settings -> API (or "API Keys"):
//   supabaseUrl:     the Project URL, e.g. https://abcdefgh.supabase.co
//   supabaseAnonKey: the "anon public" key or the "publishable" key (sb_publishable_...)
//
// These are safe to commit and publish: the publishable/anon key only grants
// what the row-level security policies in supabase/neonsprint_leaderboard.sql
// allow (read scores, submit a score). Never put the service_role / secret key here.
window.NEONSPRINT_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
};
