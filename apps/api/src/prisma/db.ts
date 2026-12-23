
import { contractFromJson } from "@prisma/orm-postgres/static";
import postgres from "@prisma/orm-postgres/runtime";

import type { Contract } from "./contract.js";
import contractJson from "./contract.json" with { type: "json" };

const contract = contractFromJson<Contract>(contractJson);

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing from environment variables");
}

export const db = postgres({
  contract,
  url: process.env.DATABASE_URL,
});
