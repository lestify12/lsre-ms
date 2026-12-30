#!/bin/bash
# Double-click to stop the automatic sending.
LABEL="com.lsre.zkteco-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
launchctl unload "$PLIST" 2>/dev/null
rm -f "$PLIST"
echo "Stopped. (sync.command still sends once when double-clicked.)"
read -n 1 -s -r -p "Press any key to close…"
