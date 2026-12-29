import * as esbuild from "esbuild";
await esbuild.build({
  entryPoints: ["scripts/vendor-entry.mjs"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: "web/vendor/ccc.js",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
});
