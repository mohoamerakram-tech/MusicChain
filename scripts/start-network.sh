#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
FABRIC_DIR="$HOME/fabric-samples"
TEST_NET="$FABRIC_DIR/test-network"
CC_SRC="$PROJECT_DIR/chaincode/music-royalties"
CC_DEST="$FABRIC_DIR/music-royalties-cc"

if [ ! -d "$TEST_NET" ]; then
    echo "Fabric not found at $TEST_NET. Running setup-fabric.sh first..."
    bash "$SCRIPT_DIR/setup-fabric.sh"
fi

# Ensure jq is available (required by test-network anchor peer scripts)
if ! command -v jq >/dev/null 2>&1 && [ ! -x "$FABRIC_DIR/bin/jq" ]; then
    echo "==> Downloading standalone jq binary into $FABRIC_DIR/bin/jq..."
    curl -sSL https://github.com/jqlang/jq/releases/download/jq-1.7.1/jq-linux-amd64 -o "$FABRIC_DIR/bin/jq"
    chmod +x "$FABRIC_DIR/bin/jq"
fi
export PATH="$FABRIC_DIR/bin:$PATH"

echo "==> Copying chaincode to $CC_DEST (space-free Linux path)..."
rm -rf "$CC_DEST"
mkdir -p "$CC_DEST"
cp -r "$CC_SRC"/* "$CC_DEST"/

cd "$TEST_NET"
echo "==> Stopping any previous Fabric test-network..."
./network.sh down
docker volume rm -f compose_orderer.example.com compose_peer0.org1.example.com compose_peer0.org2.example.com 2>/dev/null || true

echo "==> Starting Fabric test-network and creating channel 'mychannel'..."
./network.sh up createChannel -c mychannel

echo "==> Deploying 'music-royalties' JavaScript chaincode..."
./network.sh deployCC -c mychannel -ccn music-royalties -ccp ../music-royalties-cc -ccl javascript

echo "==> Syncing organization certificates to $PROJECT_DIR/network-certs ..."
rm -rf "$PROJECT_DIR/network-certs"
mkdir -p "$PROJECT_DIR/network-certs"
cp -r "$TEST_NET/organizations" "$PROJECT_DIR/network-certs/organizations"

echo "=== Fabric Network & music-royalties Chaincode READY! ==="
