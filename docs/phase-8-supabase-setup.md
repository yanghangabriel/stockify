# Phase 8 Supabase setup

The project currently has a Supabase PostgreSQL connection for Prisma, but it does not include a Supabase Auth URL or public key. Add the values from the existing Supabase project's API settings to local environment files:

- `apps/web/.env`: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (or publishable key). These values are public client configuration; do not use a service-role key here.
- `apps/api/.env`: `SUPABASE_URL`, `STOCKIFY_WEB_URL`, and, only for legacy HS256 signing, `SUPABASE_JWT_SECRET`.
- `STOCKIFY_INITIAL_OWNER_EMAIL` must match the verified Supabase Auth email of the first owner who claims existing Stockify records. Leave it unset if there is no legacy data to claim.

In Supabase Auth URL configuration, allow the frontend origins you use (for example `http://localhost:5173`) and the `/reset-password` redirect path. Enable email confirmation if you want only verified accounts to create workspaces and accept invites.

The avatar feature uses a public `avatars` Storage bucket and stores each picture under `<auth-user-id>/avatar.<extension>`. Create the bucket in Supabase Storage and apply policies equivalent to these, replacing `avatars` if `VITE_SUPABASE_AVATAR_BUCKET` differs:

```sql
create policy "Public avatar reads"
on storage.objects for select to public
using (bucket_id = 'avatars');

create policy "Users upload their own avatar"
on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users update their own avatar"
on storage.objects for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
```

These storage statements are setup instructions only. No Supabase Storage settings or database migrations were applied.
