'use strict';

const path = require('path');
const express = require('express');
const cors = require('cors');
const {
    withContract,
    decodeJson,
    CHANNEL_NAME,
    CHAINCODE_NAME,
    TEST_NETWORK_PATH,
} = require('./fabricClient');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use(express.static(path.resolve(__dirname, '..', '..', 'frontend')));

function extractErrorMessage(err) {
    if (err && Array.isArray(err.details) && err.details.length > 0 && err.details[0].message) {
        return err.details[0].message;
    }
    return err ? err.message : 'Unknown error';
}

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        channel: CHANNEL_NAME,
        chaincode: CHAINCODE_NAME,
        testNetworkPath: TEST_NETWORK_PATH,
    });
});

// Seed sample tracks (Org1)
app.post('/api/tracks/init', async (req, res) => {
    try {
        const org = req.header('x-org') || 'org1';
        const result = await withContract(org, async (contract) => {
            const bytes = await contract.submitTransaction('InitLedger');
            return decodeJson(bytes);
        });
        res.status(201).json({ org, tracks: result });
    } catch (err) {
        res.status(500).json({ error: extractErrorMessage(err) });
    }
});

// Query all tracks (Org1 or Org2)
app.get('/api/tracks', async (req, res) => {
    try {
        const org = req.header('x-org') || 'org1';
        const tracks = await withContract(org, async (contract) => {
            const bytes = await contract.evaluateTransaction('GetAllTracks');
            return decodeJson(bytes);
        });
        res.json({ org, tracks });
    } catch (err) {
        res.status(500).json({ error: extractErrorMessage(err) });
    }
});

// Query one track by ID (Org1 or Org2)
app.get('/api/tracks/:id', async (req, res) => {
    try {
        const org = req.header('x-org') || 'org1';
        const track = await withContract(org, async (contract) => {
            const bytes = await contract.evaluateTransaction('ReadTrack', req.params.id);
            return decodeJson(bytes);
        });
        res.json({ org, track });
    } catch (err) {
        res.status(404).json({ error: extractErrorMessage(err) });
    }
});

// Query full immutable ledger history of a track (Org1 or Org2)
app.get('/api/tracks/:id/history', async (req, res) => {
    try {
        const org = req.header('x-org') || 'org1';
        const history = await withContract(org, async (contract) => {
            const bytes = await contract.evaluateTransaction('GetTrackHistory', req.params.id);
            return decodeJson(bytes);
        });
        res.json({ org, trackId: req.params.id, history });
    } catch (err) {
        res.status(500).json({ error: extractErrorMessage(err) });
    }
});

// Register a new song + royalty split (Org1 - Artist/Label only)
app.post('/api/tracks', async (req, res) => {
    try {
        const org = req.header('x-org') || 'org1';
        const { trackId, title, isrc, artistName, royaltyPerStream, rightsHolders } = req.body;

        const track = await withContract(org, async (contract) => {
            const bytes = await contract.submitTransaction(
                'RegisterTrack',
                String(trackId || ''),
                String(title || ''),
                String(isrc || ''),
                String(artistName || ''),
                String(royaltyPerStream || ''),
                JSON.stringify(rightsHolders || [])
            );
            return decodeJson(bytes);
        });
        res.status(201).json({ org, track });
    } catch (err) {
        res.status(400).json({ error: extractErrorMessage(err) });
    }
});

// Record streams & automatically calculate/credit royalties (Org2 - Platform only)
app.post('/api/tracks/:id/streams', async (req, res) => {
    try {
        const org = req.header('x-org') || 'org2';
        const { streamsCount } = req.body;

        const track = await withContract(org, async (contract) => {
            const bytes = await contract.submitTransaction(
                'RecordStreams',
                req.params.id,
                String(streamsCount || '')
            );
            return decodeJson(bytes);
        });
        res.json({ org, track });
    } catch (err) {
        res.status(400).json({ error: extractErrorMessage(err) });
    }
});

// Update / transfer royalty rights split (Org1 - Artist/Label only)
app.put('/api/tracks/:id/rights', async (req, res) => {
    try {
        const org = req.header('x-org') || 'org1';
        const { rightsHolders } = req.body;

        const track = await withContract(org, async (contract) => {
            const bytes = await contract.submitTransaction(
                'TransferRights',
                req.params.id,
                JSON.stringify(rightsHolders || [])
            );
            return decodeJson(bytes);
        });
        res.json({ org, track });
    } catch (err) {
        res.status(400).json({ error: extractErrorMessage(err) });
    }
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Music Royalties Backend API listening on http://0.0.0.0:${PORT}`);
    console.log(`Channel: ${CHANNEL_NAME} | Chaincode: ${CHAINCODE_NAME}`);
});
