#!/usr/bin/env bash
# Builds community_finder.app into mac/dist/.
# Requires only the Xcode command line tools (swiftc, iconutil, codesign).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$HERE")"
APP_NAME="community_finder"          # the bundle on disk, and the repo name
DISPLAY_NAME="Community Finder"      # what macOS shows: Dock, menu bar, Finder
BUILD="$HERE/build"
DIST="$HERE/dist"
APP="$DIST/$APP_NAME.app"

rm -rf "$BUILD" "$APP"
mkdir -p "$BUILD" "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "→ compiling"
swiftc -O -target "$(uname -m)-apple-macos13.0" \
  "$HERE/Sources/StaticServer.swift" "$HERE/Sources/main.swift" \
  -o "$APP/Contents/MacOS/fyc"

echo "→ bundling the site"
mkdir -p "$APP/Contents/Resources/web"
# The footer of every screen links to Privacy and Terms, and only index.html
# was copied in — so both links were a plain-text 404 from the bundled server,
# in the one build of this app where there is no browser tab to escape to.
# site.webmanifest is here because index.html asks for it on every load.
# sw.js is here because index.html registers it on any localhost origin, and
# the bundled server is one — so without it every launch fetched a file that
# was not in the bundle and got a 404. Harmless, since the registration is
# caught, but the app is already offline by construction and a worker that
# cannot be found is not what "offline copy" in the title bar should mean.
cp "$ROOT/index.html" "$ROOT/privacy.html" "$ROOT/terms.html" \
   "$ROOT/site.webmanifest" "$ROOT/sw.js" "$APP/Contents/Resources/web/"
cp -R "$ROOT/assets" "$ROOT/src" "$APP/Contents/Resources/web/"

# Which commit this copy is, so an old app passing for a new one says so: in
# the window's subtitle, on You and in About. Built once from another branch
# and left in Applications, it looked exactly like a layout bug.
COMMIT="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
# Only characters that need no escaping in JSON or the plist: a branch may
# legally be called a"b or a&b.
BRANCH="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null | tr -cd 'A-Za-z0-9._/-')"
[ -n "$BRANCH" ] || BRANCH=unknown
BUILT="$(date +%Y-%m-%d)"
DIRTY=false
DIRTY_TEXT=""
if [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  DIRTY=true; DIRTY_TEXT=" with uncommitted changes"
fi
printf '{"commit":"%s","branch":"%s","built":"%s","dirty":%s}\n' "$COMMIT" "$BRANCH" "$BUILT" "$DIRTY" \
  > "$APP/Contents/Resources/web/build.json"

echo "→ icon"
swift "$HERE/makeicon.swift" "$BUILD/AppIcon.iconset" >/dev/null
iconutil -c icns "$BUILD/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"

echo "→ Info.plist"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$DISPLAY_NAME</string>
  <key>CFBundleDisplayName</key><string>$DISPLAY_NAME</string>
  <key>CFBundleExecutable</key><string>fyc</string>
  <key>CFBundleIdentifier</key><string>com.amalmehta.communityfinder</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.lifestyle</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSCameraUsageDescription</key><string>The camera takes the live selfie a buddy sees before you meet. It is only used when you open it on the Saved tab.</string>
  <key>NSHumanReadableCopyright</key><string>Built from $COMMIT$DIRTY_TEXT on $BRANCH, $BUILT</string>
</dict>
</plist>
PLIST

echo "→ signing (ad-hoc, local use)"
codesign --force --sign - --timestamp=none "$APP" >/dev/null 2>&1 || \
  echo "  (codesign skipped — the app still runs locally)"

echo
echo "Built: $APP"
echo "Open with:  open \"$APP\""
