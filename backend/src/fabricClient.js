'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const grpc = require('@grpc/grpc-js');
const { connect, signers } = require('@hyperledger/fabric-gateway');

const CHANNEL_NAME = process.env.CHANNEL_NAME || 'mychannel';
const CHAINCODE_NAME = process.env.CHAINCODE_NAME || 'music-royalties';

// Locate Fabric organizations crypto materials (copied by scripts/start-network.sh)
const DEFAULT_CERTS_PATH = path.resolve(__dirname, '..', '..', 'network-certs');
const FALLBACK_TEST_NET = path.resolve(__dirname, '..', '..', 'fabric-samples', 'test-network');
const TEST_NETWORK_PATH = process.env.TEST_NETWORK_PATH
    ? path.resolve(process.env.TEST_NETWORK_PATH)
    : (fs.existsSync(path.join(DEFAULT_CERTS_PATH, 'organizations')) ? DEFAULT_CERTS_PATH : FALLBACK_TEST_NET);

const ORG_CONFIGS = {
    org1: {
        mspId: 'Org1MSP',
        peerEndpoint: process.env.ORG1_PEER_ENDPOINT || 'localhost:7051',
        peerHostAlias: 'peer0.org1.example.com',
        cryptoPath: path.join(TEST_NETWORK_PATH, 'organizations', 'peerOrganizations', 'org1.example.com'),
        userName: 'User1@org1.example.com',
        peerName: 'peer0.org1.example.com',
    },
    org2: {
        mspId: 'Org2MSP',
        peerEndpoint: process.env.ORG2_PEER_ENDPOINT || 'localhost:9051',
        peerHostAlias: 'peer0.org2.example.com',
        cryptoPath: path.join(TEST_NETWORK_PATH, 'organizations', 'peerOrganizations', 'org2.example.com'),
        userName: 'User1@org2.example.com',
        peerName: 'peer0.org2.example.com',
    },
};

const utf8Decoder = new TextDecoder();

function getFirstFile(dirPath) {
    if (!fs.existsSync(dirPath)) {
        throw new Error(`Fabric crypto directory not found: ${dirPath}. Is the Fabric test-network running?`);
    }
    const files = fs.readdirSync(dirPath).filter((f) => !f.startsWith('.'));
    if (files.length === 0) {
        throw new Error(`No files found in ${dirPath}`);
    }
    return path.join(dirPath, files[0]);
}

function getOrgKey(orgHeader) {
    const normalized = String(orgHeader || 'org1').toLowerCase().trim();
    if (!ORG_CONFIGS[normalized]) {
        throw new Error(`Unknown organization "${orgHeader}". Use "org1" (Artist) or "org2" (Platform).`);
    }
    return normalized;
}

/**
 * Open a short-lived Fabric Gateway connection for the requested organization (org1 or org2),
 * run the callback with the contract instance, and close cleanly.
 */
async function withContract(orgHeader, fn) {
    const orgKey = getOrgKey(orgHeader);
    const cfg = ORG_CONFIGS[orgKey];

    const tlsCertPath = path.join(cfg.cryptoPath, 'peers', cfg.peerName, 'tls', 'ca.crt');
    const certDir = path.join(cfg.cryptoPath, 'users', cfg.userName, 'msp', 'signcerts');
    const keyDir = path.join(cfg.cryptoPath, 'users', cfg.userName, 'msp', 'keystore');

    const tlsRootCert = fs.readFileSync(tlsCertPath);
    const credentials = fs.readFileSync(getFirstFile(certDir));
    const privateKeyPem = fs.readFileSync(getFirstFile(keyDir));
    const privateKey = crypto.createPrivateKey(privateKeyPem);

    const tlsCredentials = grpc.credentials.createSsl(tlsRootCert);
    const client = new grpc.Client(cfg.peerEndpoint, tlsCredentials, {
        'grpc.ssl_target_name_override': cfg.peerHostAlias,
    });

    const gateway = connect({
        client,
        identity: { mspId: cfg.mspId, credentials },
        signer: signers.newPrivateKeySigner(privateKey),
        evaluateOptions: () => ({ deadline: Date.now() + 10000 }),
        endorseOptions: () => ({ deadline: Date.now() + 20000 }),
        submitOptions: () => ({ deadline: Date.now() + 15000 }),
        commitStatusOptions: () => ({ deadline: Date.now() + 60000 }),
    });

    try {
        const network = gateway.getNetwork(CHANNEL_NAME);
        const contract = network.getContract(CHAINCODE_NAME);
        return await fn(contract, cfg);
    } finally {
        gateway.close();
        client.close();
    }
}

function decodeJson(bytes) {
    const str = utf8Decoder.decode(bytes);
    if (!str) return null;
    try {
        return JSON.parse(str);
    } catch {
        return str;
    }
}

module.exports = {
    withContract,
    decodeJson,
    CHANNEL_NAME,
    CHAINCODE_NAME,
    TEST_NETWORK_PATH,
};
