#!/bin/bash
# Double-click to run the bridge every 2 minutes in the background on this Mac (and at login).
cd "$(dirname "$0")" || exit 1
DIR="$(pwd)"
NODE="$(command -v node)"
LABEL="com.lsre.zkteco-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

echo "── LSRE HRIS · install automatic sending ──"
if [ -z "$NODE" ]; then
  echo "Node.js isn't installed. Install it from https://nodejs.org and run this again."
  read -n 1 -s -r -p "Press any key to close…"; exit 1
fi
if [ ! -f "$DIR/bridge.js" ] || [ ! -f "$DIR/.env" ] || [ ! -d "$DIR/node_modules" ]; then
  echo "Run this from the zkteco-bridge folder after 'npm install' and after making .env (see README)."
  read -n 1 -s -r -p "Press any key to close…"; exit 1
fi
# The old LUXE-HRIS sync wrote to the old database; stop it so the machine isn't read twice.
OLD="$HOME/Library/LaunchAgents/com.luxe.zktecosync.plist"
if [ -f "$OLD" ]; then launchctl unload "$OLD" 2>/dev/null; rm -f "$OLD"; echo "Stopped the old LUXE-HRIS sync."; fi

mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/bridge.js</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>StartInterval</key><integer>120</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$DIR/bridge.log</string>
  <key>StandardErrorPath</key><string>$DIR/bridge.log</string>
</dict></plist>
PL
launchctl unload "$PLIST" 2>/dev/null
launchctl load "$PLIST"
echo "Installed. It sends now, then every 2 minutes. Log: $DIR/bridge.log"
read -n 1 -s -r -p "Press any key to close…"
