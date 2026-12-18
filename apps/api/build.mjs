import { access, cp, readFile } from "node:fs/promises";
import { builtinModules, createRequire } from "node:module";
import { join } from "node:path";
import { transform } from "@swc/core";
import { build } from "esbuild";

// esbuild can't emit decorator metadata, which Nest's DI needs, so swc
// compiles each TS file and esbuild only bundles.
const swc = {
  name: "swc",
  setup(b) {
    b.onLoad({ filter: /\.tsx?$/ }, async ({ path }) => {
      const { code } = await transform(await readFile(path, "utf8"), {
        filename: path,
        sourceMaps: "inline",
        jsc: {
          parser: {
            syntax: "typescript",
            decorators: true,
            tsx: path.endsWith("x"),
          },
          transform: {
            legacyDecorator: true,
            decoratorMetadata: true,
            react: { runtime: "automatic" },
          },
          target: "es2022",
        },
      });
      return { contents: code, loader: "js" };
    });
  },
};

// Packages like nestjs-zod load optional peers through their own
// createRequire(import.meta.url), which esbuild can't follow. Turn those calls
// back into require() so the peer gets bundled.
const localRequire = {
  name: "local-require",
  setup(b) {
    b.onLoad({ filter: /node_modules.*\.mjs$/ }, async ({ path }) => {
      const code = await readFile(path, "utf8");
      if (!code.includes("createRequire(import.meta.url)")) return;
      return {
        contents: code.replace(/\b__require\(/g, "require("),
        loader: "js",
      };
    });
  },
};

// Native packages and optional integrations stay outside the JS bundle.
const external = [
  "sharp",
  "@nestjs/websockets",
  "class-transformer",
  "class-validator",
  "@fastify/*",
  "pg-native",
  "swagger-ui-dist",
  "@grpc/*",
  "@nats-io/*",
  "amqp-connection-manager",
  "amqplib",
  "kafkajs",
  "mqtt",
];

await build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  sourcemap: true,
  plugins: [swc, localRequire],
  alias: { "~": "./src" },
  external,
  banner: {
    js: "import { createRequire as __kanCreateRequire } from 'node:module'; const require = __kanCreateRequire(import.meta.url);",
  },
  logLevel: "warning",
});

// The image ships the native closure below. Other external imports must be
// optional and either lazy or protected by try/catch.
const allowed = [
  ...external.map((e) => e.replace("/*", "/")),
  "ws", // pglite's socket fallback, local dev only
  "@aws-sdk/signature-v4-crt",
  "ajv", // strings inside ajv's generated code
  "ajv-formats",
];
const leftover = [
  ...(await readFile("dist/main.mjs", "utf8")).matchAll(
    /\b\w*require\d*\("([^".][^"]*)"\)/g,
  ),
]
  .map((m) => m[1].replace(/^node:/, ""))
  .filter(
    (id) =>
      !builtinModules.includes(id.split("/")[0]) &&
      !builtinModules.includes(id) &&
      !allowed.some(
        (a) => id === a || id.startsWith(a.endsWith("/") ? a : `${a}/`),
      ),
  );
if (leftover.length) {
  throw new Error(
    `Unbundled runtime requires: ${[...new Set(leftover)].join(", ")}`,
  );
}

// Copy the exact dependency tree selected by the frozen install on the
// runtime platform. Nested copies preserve versions even with pnpm hoisting.
async function copyRuntimePackage(
  name,
  requireFrom,
  destination,
  optional = false,
) {
  for (const root of requireFrom.resolve.paths(name) ?? []) {
    const source = join(root, name);
    const manifest = join(source, "package.json");
    try {
      await access(manifest);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }

    const target = join(destination, name);
    const { dependencies = {}, optionalDependencies = {} } = JSON.parse(
      await readFile(manifest, "utf8"),
    );
    await cp(source, target, {
      recursive: true,
      dereference: true,
      filter: (entry) => entry !== join(source, "node_modules"),
    });
    const nestedRequire = createRequire(manifest);
    for (const dependency of Object.keys(dependencies)) {
      if (!(dependency in optionalDependencies)) {
        await copyRuntimePackage(
          dependency,
          nestedRequire,
          join(target, "node_modules"),
        );
      }
    }
    for (const dependency of Object.keys(optionalDependencies)) {
      await copyRuntimePackage(
        dependency,
        nestedRequire,
        join(target, "node_modules"),
        true,
      );
    }
    return;
  }
  if (!optional) throw new Error(`Missing production dependency: ${name}`);
}

await copyRuntimePackage(
  "sharp",
  createRequire(import.meta.url),
  "dist/node_modules",
);
