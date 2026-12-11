#!/usr/bin/env bash
set -euo pipefail

TEST_NET="$HOME/fabric-samples/test-network"
if [ -d "$TEST_NET" ]; then
    cd "$TEST_NET"
    ./network.sh down
    docker volume rm -f compose_orderer.example.com compose_peer0.org1.example.com compose_peer0.org2.example.com 2>/dev/null || true
    echo "Fabric test-network stopped and cleaned up."
else
    echo "No Fabric test-network found at $TEST_NET."
fi
