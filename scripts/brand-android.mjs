/**
 * Installs the SESAME launcher icon, splash screen (light and dark) and
 * notification icon in the Android project, and the DayNight app theme. Run it once after `npx cap add android`, and again after
 * `npm run icons`; running it twice changes nothing.
 *
 *   npm run android:brand [-- <android folder>]
 */
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'design/android/res');
const RES = join(process.argv[2] ? resolve(process.argv[2]) : join(ROOT, 'android'), 'app/src/main/res');
const STYLES = join(RES, 'values/styles.xml');

const LAUNCH_STYLE = `<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenBackground">@color/splash_background</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/splash_icon</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>`;
// Read once, without a separate existence check that the file could change after.
let styles;
try {
  styles = readFileSync(STYLES, 'utf8');
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
  console.error(`✗ ${STYLES} not found. Run \`npx cap add android\` first.`);
  process.exit(1);
}
const block = /<style name="AppTheme\.NoActionBarLaunch"[\s\S]*?<\/style>/;
if (!block.test(styles)) {
  console.error('✗ styles.xml has no AppTheme.NoActionBarLaunch style: the Capacitor template has changed.');
  process.exit(1);
}

// The template's own artwork: replaced by the vectors below. Left in place, the
// drawable-v24 foreground would win over ours.
const replaced = /^(ic_launcher(_round|_foreground|_background)?|splash)\.(png|webp|xml)$/;
for (const folder of readdirSync(RES)) {
  if (!/^(drawable|mipmap)/.test(folder)) continue;
  for (const file of readdirSync(join(RES, folder))) {
    if (replaced.test(file)) rmSync(join(RES, folder, file));
  }
}

cpSync(SOURCE, RES, { recursive: true });
// DayNight: the web view then reports the phone's dark mode to the page
// (prefers-color-scheme), and Android picks the values-night splash colours.
writeFileSync(
  STYLES,
  styles
    .replace(block, LAUNCH_STYLE)
    .replace('parent="Theme.AppCompat.Light.NoActionBar"', 'parent="Theme.AppCompat.DayNight.NoActionBar"')
    .replace('parent="Theme.AppCompat.Light.DarkActionBar"', 'parent="Theme.AppCompat.DayNight.DarkActionBar"'),
);
console.log(`✓ SESAME icons and splash screen installed in ${RES}`);
