-- Prepare the private admin allowlist. No ranking or player data is changed.
BEGIN;
CREATE TABLE IF NOT EXISTS minton_sync.admin_users (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE minton_sync.admin_users FROM PUBLIC, anon, authenticated;
ALTER TABLE minton_sync.admin_users ENABLE ROW LEVEL SECURITY;
COMMIT;

-- Create a confirmed email/password user in Supabase Authentication > Users,
-- then register that user's UUID in this table using the SQL Editor:
-- INSERT INTO minton_sync.admin_users (user_id)
-- VALUES ('YOUR_AUTH_USER_UUID'::uuid) ON CONFLICT DO NOTHING;
SELECT count(*) AS admin_count FROM minton_sync.admin_users;
