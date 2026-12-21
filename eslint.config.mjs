import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import path from "node:path";

const SERVER_DIR = path.resolve(import.meta.dirname, "src/server");

function isServerImport(sourceValue, filename) {
  if (typeof sourceValue !== "string") return false;
  if (sourceValue === "@/server" || sourceValue.startsWith("@/server/")) {
    return true;
  }
  if (sourceValue.startsWith(".") && typeof filename === "string") {
    const resolved = path.resolve(path.dirname(filename), sourceValue);
    return (
      resolved === SERVER_DIR || resolved.startsWith(`${SERVER_DIR}${path.sep}`)
    );
  }
  return false;
}

function isUseClientFile(programNode) {
  return programNode.body.some(
    (statement) =>
      statement.type === "ExpressionStatement" &&
      statement.directive === "use client"
  );
}

const localPlugin = {
  rules: {
    "no-server-import-in-client": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Melarang impor modul dari src/server pada berkas dengan direktif 'use client'.",
        },
        schema: [],
        messages: {
          forbidden:
            "Berkas klien ('use client') tidak boleh mengimpor modul server '{{source}}'. Gunakan src/lib/api-client.ts.",
        },
      },
      create(context) {
        let clientFile = false;
        return {
          Program(node) {
            clientFile = isUseClientFile(node);
          },
          ImportDeclaration(node) {
            if (
              clientFile &&
              isServerImport(node.source.value, context.filename)
            ) {
              context.report({
                node: node.source,
                messageId: "forbidden",
                data: { source: node.source.value },
              });
            }
          },
          ExportNamedDeclaration(node) {
            if (
              clientFile &&
              node.source &&
              isServerImport(node.source.value, context.filename)
            ) {
              context.report({
                node: node.source,
                messageId: "forbidden",
                data: { source: node.source.value },
              });
            }
          },
          ExportAllDeclaration(node) {
            if (
              clientFile &&
              isServerImport(node.source.value, context.filename)
            ) {
              context.report({
                node: node.source,
                messageId: "forbidden",
                data: { source: node.source.value },
              });
            }
          },
        };
      },
    },
  },
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "node_modules/**",
    "data/**",
    "data-dev/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
  ]),
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      local: localPlugin,
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "no-console": ["error", { allow: ["error", "warn"] }],
      "local/no-server-import-in-client": "error",
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/server",
                "@/server/*",
                "../server",
                "../server/*",
                "../../server",
                "../../server/*",
              ],
              message:
                "Komponen di src/components tidak boleh mengimpor kode dari src/server. Gunakan src/lib/api-client.ts.",
            },
          ],
        },
      ],
    },
  },
]);
