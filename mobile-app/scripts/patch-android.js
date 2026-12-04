// Small tweaks to the generated android/ project: portrait only, storage permission for old Android.
const fs = require("fs");
const path = require("path");
const mf = path.join(__dirname, "..", "android", "app", "src", "main", "AndroidManifest.xml");
if (!fs.existsSync(mf)) { console.error("android/ not found. Run: npm run android:add"); process.exit(1); }
let x = fs.readFileSync(mf, "utf8");
if (!x.includes("screenOrientation")) x = x.replace("<activity", '<activity android:screenOrientation="portrait"');
if (!x.includes("WRITE_EXTERNAL_STORAGE"))
  x = x.replace("</manifest>", '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />\n</manifest>');
fs.writeFileSync(mf, x);
console.log("AndroidManifest.xml patched");
