import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  globalIgnores([
    // Next.js generated files
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",

    // Historical EdgeLog backups
    "**/*.backup.tsx",
    "**/*-backup.tsx",
    "**/*.local-backup.tsx",
    "**/*.before-*.tsx",
    "**/*.pre-*.tsx",

    // Historical JavaScript and TypeScript backups
    "**/*.backup.ts",
    "**/*-backup.ts",
    "**/*.before-*.ts",
    "**/*.pre-*.ts",
  ]),
]);

export default eslintConfig;