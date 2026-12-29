// Loads variables from ./.env into process.env when they are not already set.
// Import this module FIRST in scripts that import the Prisma client directly.
import fs from "node:fs";
import path from "node:path";

if (!process.env.DATABASE_URL) {
  const file = path.join(process.cwd(), ".env");
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?\s*$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  }
}

export {};
