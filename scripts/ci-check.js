const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ejs = require("ejs");

const root = path.resolve(__dirname, "..");
const skip = new Set(["node_modules", ".git", "public"]);

function walk(dir, ext, out = [], skipDirs = skip) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, ext, out, skipDirs);
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

let failures = 0;

for (const file of walk(root, ".js")) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (err) {
    failures++;
    console.error(`✗ JS ${path.relative(root, file)}\n${err.stderr}`);
  }
}

for (const file of walk(path.join(root, "public", "views"), ".ejs", [], new Set())) {
  try {
    ejs.compile(fs.readFileSync(file, "utf8"), { filename: file });
  } catch (err) {
    failures++;
    console.error(`✗ EJS ${path.relative(root, file)}\n${err.message}`);
  }
}

if (failures) {
  console.error(`\n${failures} fichier(s) en erreur.`);
  process.exit(1);
}
console.log("Tous les fichiers JS et EJS sont valides.");
