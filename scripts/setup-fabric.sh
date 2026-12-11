#!/usr/bin/env bash
set -euo pipefail

FABRIC_DIR="$HOME/fabric-samples"

if [ -d "$FABRIC_DIR/test-network" ] && [ -x "$FABRIC_DIR/bin/peer" ]; then
    echo "Hyperledger Fabric is already installed in $FABRIC_DIR"
    exit 0
fi

echo "Downloading Hyperledger Fabric samples, binaries, and Docker images into $HOME ..."
cd "$HOME"
curl -sSLO https://raw.githubusercontent.com/hyperledger/fabric/main/scripts/install-fabric.sh
chmod +x install-fabric.sh
./install-fabric.sh docker samples binary

echo "Done! Hyperledger Fabric installed at $FABRIC_DIR"
