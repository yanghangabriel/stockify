# Activate the first Stockify Owner

This bootstrap uses the Supabase Auth account that already exists. It does not create an Auth user, accept a role or workspace ID from the browser, or move unassigned product/inventory data.

## Configure the API

Set these server-side environment variables on the API host (never in Vite):

- `STOCKIFY_INITIAL_OWNER_EMAIL` — the verified email on your existing Supabase Auth user.
- `STOCKIFY_INITIAL_WORKSPACE_NAME` — optional name used only when no workspace exists. Defaults to `Stockify Workspace`.
- `STOCKIFY_INITIAL_WORKSPACE_ID` — optional existing workspace ID. Use this when the database has more than one workspace. If omitted, bootstrap selects the only existing workspace, creates one if none exist, and safely refuses when multiple exist.

Keep `DATABASE_URL`, `SUPABASE_URL`, and any JWT signing secret on the API host only. Restart the API after setting the variables.

## Activate once

1. Confirm the Supabase Auth user is email-verified and that its email matches `STOCKIFY_INITIAL_OWNER_EMAIL`.
2. Sign in to Stockify with that account.
3. If the account has no workspace, the setup screen shows **Activate Owner account**. Click it once.
4. The API verifies the Supabase JWT and verified email, then atomically creates or selects the workspace and creates/promotes the matching workspace membership to `Owner`.
5. The bootstrap is rejected after any workspace Owner exists. The normal workspace-creation API also requires an existing workspace Owner; it cannot grant Owner to a new ordinary signup.

If there are several workspaces and no `STOCKIFY_INITIAL_WORKSPACE_ID` is configured, the API returns an error and changes nothing. Set the intended workspace ID on the API host and retry. Existing unassigned records are left untouched for a separately approved data migration.

After successful activation, remove `STOCKIFY_INITIAL_OWNER_EMAIL` and the optional initial workspace variables from the API environment. The database Owner membership remains the durable one-time guard, and the endpoint will continue to reject another bootstrap attempt.
