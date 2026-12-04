// Copies the calculator's web files (one level up) into www/ so Capacitor can package them.
const fs = require("fs");
const path = require("path");
const src = path.join(__dirname, "..", "..");
const out = path.join(__dirname, "..", "www");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "lib"), { recursive: true });
const copy = (from, to) => {
  const f = path.join(src, from);
  if (!fs.existsSync(f)) { console.error("Missing file: " + f); process.exit(1); }
  fs.copyFileSync(f, path.join(out, to));
};
copy("DC Rate Registry Calculator.html", "index.html");
copy("styles.css", "styles.css");
copy("script.js", "script.js");
copy("lib/pdf-lib.min.js", "lib/pdf-lib.min.js");
console.log("Web files copied to www/");
