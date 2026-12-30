#!/bin/bash
# Double-click to send the fingerprint machine's punches to the HRIS now.
cd "$(dirname "$0")" || exit 1
echo "── LSRE HRIS · fingerprint machine ──"
node bridge.js
echo ""
read -n 1 -s -r -p "Finished. Press any key to close…"
