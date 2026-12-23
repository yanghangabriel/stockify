
import "dotenv/config";

import { definePrismaConfig } from "prisma/config";

import {
  defineConfig as ormConfig,
  postgres17,
  postgresDriver,
} from "@prisma/orm-postgres/config";

export default definePrismaConfig({
  skills: {
    agents: ["claude", "cursor", "agents", "devin"],
  },

  orm: ormConfig({
    contract: {
      path: "prisma/contract.prisma",
      requiredCapabilities: [...postgres17, ...postgresDriver],
    },

    output: "src/prisma",

    db: {
      connection: process.env["DIRECT_URL"]!,
    },

    migrations: {
      dir: "prisma/migrations",
    },
  }),
});
