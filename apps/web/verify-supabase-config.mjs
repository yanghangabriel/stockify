import { readFileSync, existsSync } from "node:fs";

const env = {};
const envFiles = [".env.development.local", ".env.local", ".env.development", ".env"];
const loadedEnvFiles = [];
for (const file of envFiles) {
  const envPath = new URL(`./${file}`, import.meta.url);
  if (!existsSync(envPath)) continue;
  loadedEnvFiles.push(file);
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2").trim();
  }
}
for (const name of ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY"]) {
  if (process.env[name]) env[name] = process.env[name];
}

const apiEnvPath = new URL("../api/.env", import.meta.url);
const apiEnv = {};
if (existsSync(apiEnvPath)) {
  for (const line of readFileSync(apiEnvPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(SUPABASE_URL|STOCKIFY_INITIAL_OWNER_EMAIL)\s*=\s*(.*)\s*$/);
    if (match) apiEnv[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2").trim();
  }
}
for (const name of ["SUPABASE_URL", "STOCKIFY_INITIAL_OWNER_EMAIL"]) if (process.env[name]) apiEnv[name] = process.env[name];

const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
let parsedUrl;
try { parsedUrl = new URL(url); } catch { parsedUrl = null; }
const projectUrlValid = Boolean(parsedUrl && (parsedUrl.protocol === "https:" || (parsedUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsedUrl.hostname))) && parsedUrl.pathname === "/" && !parsedUrl.search && !parsedUrl.hash);
let apiUrl;
try { apiUrl = new URL(apiEnv.SUPABASE_URL); } catch { apiUrl = null; }
const apiProjectUrlValid = Boolean(apiUrl && (apiUrl.protocol === "https:" || (apiUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(apiUrl.hostname))) && apiUrl.pathname === "/" && !apiUrl.search && !apiUrl.hash);
let keyKind = "missing";
if (key?.startsWith("sb_publishable_")) keyKind = "publishable";
else if (key?.startsWith("sb_secret_")) keyKind = "secret";
else if (key) {
  try {
    const payload = JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    keyKind = payload.role === "anon" ? "legacy-anon" : payload.role === "service_role" ? "service-role" : "unrecognized";
  } catch { keyKind = "unrecognized"; }
}

let authHttpStatus = null;
let authReachable = false;
if (projectUrlValid && ["publishable", "legacy-anon"].includes(keyKind)) {
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/settings`, {
      headers: { apikey: key }, signal: AbortSignal.timeout(10000),
    });
    authHttpStatus = response.status;
    authReachable = response.ok;
  } catch { /* Deliberately omit exception details because they may include the URL. */ }
}

console.log(JSON.stringify({
  envFileFound: loadedEnvFiles.length > 0,
  envFilesFound: loadedEnvFiles.length,
  projectUrlConfigured: Boolean(url),
  projectUrlValid,
  projectUrlContainsRestPath: Boolean(url?.includes("/rest/v1/")),
  apiSupabaseUrlConfigured: Boolean(apiEnv.SUPABASE_URL),
  apiSupabaseUrlValid: apiProjectUrlValid,
  apiInitialOwnerEmailConfigured: Boolean(apiEnv.STOCKIFY_INITIAL_OWNER_EMAIL),
  frontendKeyConfigured: Boolean(key),
  frontendKeyKind: keyKind,
  authEndpointReachable: authReachable,
  authHttpStatus,
}));

if (loadedEnvFiles.length === 0 && !process.env.VITE_SUPABASE_URL) process.exitCode = 1;
if (!projectUrlValid || !["publishable", "legacy-anon"].includes(keyKind) || !authReachable) process.exitCode = 1;
