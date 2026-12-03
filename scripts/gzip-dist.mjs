import { gzipSync } from "zlib";
import { readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { extname, join } from "path";

const compressible = new Set([
  ".css",
  ".html",
  ".js",
  ".json",
  ".svg",
  ".txt",
  ".webmanifest",
]);

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const filePath = join(dir, name);
    if (statSync(filePath).isDirectory()) {
      walk(filePath, files);
    } else {
      files.push(filePath);
    }
  }
  return files;
}

const dist = join(process.cwd(), "dist");
let count = 0;

for (const filePath of walk(dist)) {
  if (!compressible.has(extname(filePath).toLowerCase())) {
    continue;
  }
  const source = readFileSync(filePath);
  const gzipped = gzipSync(source, { level: 9 });
  writeFileSync(`${filePath}.gz`, gzipped);
  count += 1;
  console.log(
    `${filePath.replace(process.cwd() + "/", "")}: ${source.length} -> ${gzipped.length} gzip bytes`,
  );
}

console.log(`Wrote ${count} gzip files`);
