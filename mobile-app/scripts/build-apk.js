// One command: npm run apk  ->  android/app/build/outputs/apk/debug/app-debug.apk
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const run = (cmd, cwd) => execSync(cmd, { cwd: cwd || root, stdio: "inherit" });
run("npm run prepare-web"); // Capacitor needs www/ to exist before "cap add"
if (!fs.existsSync(path.join(root, "android"))) run("npx cap add android");
if (fs.existsSync(path.join(root, "assets", "icon-only.png"))) { try { run("npm run icons"); } catch (e) { console.warn("Icon step skipped"); } }
run("npm run android:sync");
const win = process.platform === "win32";
run(win ? "gradlew.bat assembleDebug" : "./gradlew assembleDebug", path.join(root, "android"));
console.log("\nDone. APK: " + path.join(root, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk"));
