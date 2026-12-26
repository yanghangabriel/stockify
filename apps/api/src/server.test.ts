import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://stockify_test:unused@127.0.0.1:5432/stockify_test";
process.env.CORS_ORIGINS = "http://localhost:5173";

const { app } = await import("./server.js");
const { isConfiguredInitialOwner, selectBootstrapWorkspace } = await import("./services/ownerBootstrap.js");
const { lookupSupabaseAuthUser } = await import("./services/supabaseAuthUser.js");
let server: ReturnType<typeof app.listen>;
let baseUrl: string;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

describe("API production safeguards", () => {
  it("serves a health check with security headers", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.ok(response.headers.get("x-request-id"));
  });

  it("rejects an unconfigured browser origin", async () => {
    const response = await fetch(`${baseUrl}/api/health`, { headers: { Origin: "https://attacker.invalid" } });
    assert.equal(response.status, 403);
  });

  it("requires a verified JWT identity matching the server-configured owner email", () => {
    const user = { id: "00000000-0000-4000-8000-000000000001", email: "owner@example.com", emailVerified: true, fullName: "Owner" };
    assert.equal(isConfiguredInitialOwner(user, " OWNER@example.com "), true);
    assert.equal(isConfiguredInitialOwner({ ...user, emailVerified: false }, "owner@example.com"), false);
    assert.equal(isConfiguredInitialOwner({ ...user, email: "other@example.com" }, "owner@example.com"), false);
    assert.equal(isConfiguredInitialOwner(user, undefined), false);
  });

  it("uses Supabase Auth's confirmed timestamp instead of relying on an optional JWT claim", async () => {
    let requestedUrl = "";
    let authorization = "";
    const user = await lookupSupabaseAuthUser("signed-user-token", "00000000-0000-4000-8000-000000000001", {
      supabaseUrl: "https://project.supabase.co/",
      publishableKey: "public-project-key",
      fetcher: async (input, init) => {
        requestedUrl = String(input);
        authorization = new Headers(init?.headers).get("authorization") ?? "";
        return Response.json({
          id: "00000000-0000-4000-8000-000000000001",
          email: " OWNER@example.com ",
          email_confirmed_at: "2026-12-14T08:42:00.000Z",
          user_metadata: { full_name: "Owner" },
        });
      },
    });
    assert.equal(requestedUrl, "https://project.supabase.co/auth/v1/user");
    assert.equal(authorization, "Bearer signed-user-token");
    assert.deepEqual(user, {
      kind: "confirmed", id: "00000000-0000-4000-8000-000000000001",
      email: "owner@example.com", fullName: "Owner",
    });
    assert.equal(isConfiguredInitialOwner({ ...user, emailVerified: true }, "owner@example.com"), true);
  });

  it("rejects unconfirmed users, mismatched identities and missing safe project configuration", async () => {
    const fetcher = async () => Response.json({
      id: "00000000-0000-4000-8000-000000000001", email: "owner@example.com", email_confirmed_at: null,
    });
    assert.deepEqual(await lookupSupabaseAuthUser("token", "00000000-0000-4000-8000-000000000001", {
      supabaseUrl: "https://project.supabase.co", publishableKey: "public-key", fetcher,
    }), { kind: "unconfirmed" });
    assert.deepEqual(await lookupSupabaseAuthUser("token", "00000000-0000-4000-8000-000000000002", {
      supabaseUrl: "https://project.supabase.co", publishableKey: "public-key", fetcher,
    }), { kind: "identity-mismatch" });
    const savedPublishable = process.env.SUPABASE_PUBLISHABLE_KEY;
    const savedAnon = process.env.SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    delete process.env.SUPABASE_ANON_KEY;
    try {
      assert.deepEqual(await lookupSupabaseAuthUser("token", "user-id", {
        supabaseUrl: "https://project.supabase.co", fetcher,
      }), { kind: "unavailable" });
    } finally {
      if (savedPublishable !== undefined) process.env.SUPABASE_PUBLISHABLE_KEY = savedPublishable;
      if (savedAnon !== undefined) process.env.SUPABASE_ANON_KEY = savedAnon;
    }
  });

  it("chooses an existing target safely or creates only when no workspace exists", () => {
    assert.deepEqual(selectBootstrapWorkspace([], undefined), { kind: "create" });
    assert.deepEqual(selectBootstrapWorkspace(["workspace-1"], undefined), { kind: "existing", id: "workspace-1" });
    assert.deepEqual(selectBootstrapWorkspace(["workspace-1", "workspace-2"], "workspace-2"), { kind: "existing", id: "workspace-2" });
    assert.equal(selectBootstrapWorkspace(["workspace-1", "workspace-2"], undefined).kind, "error");
    assert.equal(selectBootstrapWorkspace(["workspace-1"], "missing-workspace").kind, "error");
  });

  it("requires a verified bearer token for the bootstrap route", async () => {
    const response = await fetch(`${baseUrl}/api/workspaces/bootstrap-owner`, { method: "POST" });
    assert.equal(response.status, 401);
  });

  it("requires the existing authentication middleware for product image routes", async () => {
    const response = await fetch(`${baseUrl}/api/products/00000000-0000-4000-8000-000000000001/images`, { method: "POST" });
    assert.equal(response.status, 401);
  });

  it("rejects unauthenticated product deletion", async () => {
    const response = await fetch(`${baseUrl}/api/products/00000000-0000-4000-8000-000000000001`, { method: "DELETE" });
    assert.equal(response.status, 401);
  });

  it("keeps admin product and inventory APIs behind authentication", async () => {
    assert.equal((await fetch(`${baseUrl}/api/products`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/inventory`)).status, 401);
  });

  it("routes storefront traffic before authentication without opening the database for invalid slugs", async () => {
    const response = await fetch(`${baseUrl}/api/storefront/INVALID`);
    assert.equal(response.status, 404);
    assert.notEqual(response.status, 401);
  });

  it("returns a consistent JSON response for unknown routes", async () => {
    const response = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(response.status, 404);
    assert.equal((await response.json() as { success: boolean }).success, false);
  });

  it("rejects malformed JSON without leaking internal errors", async () => {
    const response = await fetch(`${baseUrl}/api/products`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{invalid",
    });
    assert.equal(response.status, 400);
    const result = await response.json() as { success: boolean; message: string };
    assert.equal(result.success, false);
    assert.equal(result.message, "Request body is invalid JSON");
  });

  it("rejects request bodies above the configured size limit", async () => {
    const response = await fetch(`${baseUrl}/api/products`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: "x".repeat(1_050_000) }),
    });
    assert.equal(response.status, 413);
    assert.equal((await response.json() as { success: boolean }).success, false);
  });
});
