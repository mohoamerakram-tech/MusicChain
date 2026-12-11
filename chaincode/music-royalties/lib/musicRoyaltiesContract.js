'use strict';

const { Contract } = require('fabric-contract-api');

class MusicRoyaltiesContract extends Contract {
    constructor() {
        super('MusicRoyaltiesContract');
    }

    /**
     * Helper: Deterministic ISO timestamp from transaction timestamp
     * (Never use new Date() in Fabric chaincode, otherwise endorsing peers disagree!)
     */
    _getTxIsoTime(ctx) {
        const ts = ctx.stub.getTxTimestamp();
        const seconds = Number(ts.seconds.low !== undefined ? ts.seconds.low : ts.seconds);
        const millis = seconds * 1000 + Math.floor(ts.nanos / 1e6);
        return new Date(millis).toISOString();
    }

    /**
     * Helper: Validate rightsHolders array (must be non-empty, valid shares summing to 100)
     */
    _validateRightsHolders(rightsHolders) {
        if (!Array.isArray(rightsHolders) || rightsHolders.length === 0) {
            throw new Error('rightsHolders must be a non-empty array');
        }

        let totalPercent = 0;
        const normalized = rightsHolders.map((h) => {
            if (!h.holderId || !h.name) {
                throw new Error('Each rights holder must have holderId and name');
            }
            const sharePercent = Number(h.sharePercent);
            if (!Number.isFinite(sharePercent) || sharePercent <= 0 || sharePercent > 100) {
                throw new Error(`Invalid sharePercent for ${h.holderId}: ${h.sharePercent}`);
            }
            totalPercent += sharePercent;
            return {
                holderId: String(h.holderId).trim(),
                name: String(h.name).trim(),
                role: h.role ? String(h.role).trim() : 'RightsHolder',
                sharePercent,
                earnedAmount: Number(h.earnedAmount || 0),
            };
        });

        if (Math.abs(totalPercent - 100) > 0.0001) {
            throw new Error(`Total sharePercent must equal 100 (got ${totalPercent})`);
        }

        return normalized;
    }

    /**
     * Helper: Round currency values cleanly to 4 decimal places
     */
    _round4(num) {
        return Math.round((num + Number.EPSILON) * 10000) / 10000;
    }

    /**
     * Seed the ledger with 2 sample tracks for testing/demo
     */
    async InitLedger(ctx) {
        const now = this._getTxIsoTime(ctx);
        const callerMsp = ctx.clientIdentity.getMSPID();

        const sampleTracks = [
            {
                trackId: 'TRACK001',
                title: 'Midnight Echoes',
                isrc: 'FR-ABC-26-00001',
                artistName: 'Amina K.',
                royaltyPerStream: 0.004,
                totalStreams: 10000,
                totalRoyalties: 40,
                rightsHolders: [
                    { holderId: 'ARTIST01', name: 'Amina K.', role: 'Artist', sharePercent: 70, earnedAmount: 28 },
                    { holderId: 'PROD01', name: 'Youssef Beats', role: 'Producer', sharePercent: 30, earnedAmount: 12 },
                ],
                status: 'ACTIVE',
                createdBy: callerMsp,
                createdAt: now,
                updatedAt: now,
            },
            {
                trackId: 'TRACK002',
                title: 'Atlas Sunrise',
                isrc: 'FR-ABC-26-00002',
                artistName: 'Karim & Nora',
                royaltyPerStream: 0.005,
                totalStreams: 0,
                totalRoyalties: 0,
                rightsHolders: [
                    { holderId: 'ARTIST02', name: 'Karim', role: 'Lead Artist', sharePercent: 50, earnedAmount: 0 },
                    { holderId: 'ARTIST03', name: 'Nora', role: 'Featured Artist', sharePercent: 30, earnedAmount: 0 },
                    { holderId: 'LABEL01', name: 'Maghreb Records', role: 'Label', sharePercent: 20, earnedAmount: 0 },
                ],
                status: 'ACTIVE',
                createdBy: callerMsp,
                createdAt: now,
                updatedAt: now,
            },
        ];

        for (const track of sampleTracks) {
            await ctx.stub.putState(track.trackId, Buffer.from(JSON.stringify(track)));
        }

        return JSON.stringify(sampleTracks);
    }

    /**
     * Check if a track exists in the ledger
     */
    async TrackExists(ctx, trackId) {
        const data = await ctx.stub.getState(trackId);
        return Boolean(data && data.length > 0);
    }

    /**
     * CREATE: Register a new musical work (Org1 - Artist / Label only)
     */
    async RegisterTrack(ctx, trackId, title, isrc, artistName, royaltyPerStreamStr, rightsHoldersJson) {
        const callerMsp = ctx.clientIdentity.getMSPID();
        if (callerMsp !== 'Org1MSP') {
            throw new Error(`Access denied: only Org1MSP (Artist/Label) can register tracks (caller: ${callerMsp})`);
        }

        if (!trackId || !title || !artistName) {
            throw new Error('trackId, title, and artistName are required');
        }

        const exists = await this.TrackExists(ctx, trackId);
        if (exists) {
            throw new Error(`Track ${trackId} already exists`);
        }

        const royaltyPerStream = Number(royaltyPerStreamStr);
        if (!Number.isFinite(royaltyPerStream) || royaltyPerStream <= 0) {
            throw new Error('royaltyPerStream must be a positive number');
        }

        let parsedHolders;
        try {
            parsedHolders = JSON.parse(rightsHoldersJson);
        } catch (err) {
            throw new Error(`Invalid rightsHolders JSON: ${err.message}`);
        }

        const rightsHolders = this._validateRightsHolders(parsedHolders).map((h) => ({
            ...h,
            earnedAmount: 0,
        }));

        const now = this._getTxIsoTime(ctx);
        const track = {
            trackId: String(trackId).trim(),
            title: String(title).trim(),
            isrc: isrc ? String(isrc).trim() : '',
            artistName: String(artistName).trim(),
            royaltyPerStream,
            totalStreams: 0,
            totalRoyalties: 0,
            rightsHolders,
            status: 'ACTIVE',
            createdBy: callerMsp,
            createdAt: now,
            updatedAt: now,
        };

        await ctx.stub.putState(track.trackId, Buffer.from(JSON.stringify(track)));
        return JSON.stringify(track);
    }

    /**
     * UPDATE: Record stream count & automatically distribute royalties (Org2 - Streaming Platform only)
     */
    async RecordStreams(ctx, trackId, streamsCountStr) {
        const callerMsp = ctx.clientIdentity.getMSPID();
        if (callerMsp !== 'Org2MSP') {
            throw new Error(`Access denied: only Org2MSP (Streaming Platform) can record streams (caller: ${callerMsp})`);
        }

        const streamsCount = Number(streamsCountStr);
        if (!Number.isInteger(streamsCount) || streamsCount <= 0) {
            throw new Error('streamsCount must be a positive integer');
        }

        const trackBytes = await ctx.stub.getState(trackId);
        if (!trackBytes || trackBytes.length === 0) {
            throw new Error(`Track ${trackId} does not exist`);
        }

        const track = JSON.parse(trackBytes.toString());
        const addedRoyalties = this._round4(streamsCount * track.royaltyPerStream);

        track.totalStreams += streamsCount;
        track.totalRoyalties = this._round4(track.totalRoyalties + addedRoyalties);

        track.rightsHolders = track.rightsHolders.map((holder) => {
            const sharePayout = this._round4(addedRoyalties * (holder.sharePercent / 100));
            return {
                ...holder,
                earnedAmount: this._round4(holder.earnedAmount + sharePayout),
            };
        });

        track.updatedAt = this._getTxIsoTime(ctx);
        track.lastReportedBy = callerMsp;

        await ctx.stub.putState(trackId, Buffer.from(JSON.stringify(track)));
        return JSON.stringify(track);
    }

    /**
     * TRANSFER / UPDATE: Update or transfer royalty ownership splits (Org1 - Artist / Label only)
     * Preserves already-earned amounts for existing holders.
     */
    async TransferRights(ctx, trackId, newRightsHoldersJson) {
        const callerMsp = ctx.clientIdentity.getMSPID();
        if (callerMsp !== 'Org1MSP') {
            throw new Error(`Access denied: only Org1MSP (Artist/Label) can transfer rights (caller: ${callerMsp})`);
        }

        const trackBytes = await ctx.stub.getState(trackId);
        if (!trackBytes || trackBytes.length === 0) {
            throw new Error(`Track ${trackId} does not exist`);
        }

        let parsedHolders;
        try {
            parsedHolders = JSON.parse(newRightsHoldersJson);
        } catch (err) {
            throw new Error(`Invalid newRightsHolders JSON: ${err.message}`);
        }

        const track = JSON.parse(trackBytes.toString());
        const existingEarnings = new Map(
            track.rightsHolders.map((h) => [h.holderId, Number(h.earnedAmount || 0)])
        );

        track.rightsHolders = this._validateRightsHolders(parsedHolders).map((h) => ({
            ...h,
            earnedAmount: existingEarnings.has(h.holderId) ? existingEarnings.get(h.holderId) : 0,
        }));

        track.updatedAt = this._getTxIsoTime(ctx);
        await ctx.stub.putState(trackId, Buffer.from(JSON.stringify(track)));
        return JSON.stringify(track);
    }

    /**
     * QUERY: Read a single track by ID (Org1 & Org2)
     */
    async ReadTrack(ctx, trackId) {
        const trackBytes = await ctx.stub.getState(trackId);
        if (!trackBytes || trackBytes.length === 0) {
            throw new Error(`Track ${trackId} does not exist`);
        }
        return trackBytes.toString();
    }

    /**
     * QUERY: Get all tracks in the ledger (Org1 & Org2)
     */
    async GetAllTracks(ctx) {
        const allResults = [];
        const iterator = await ctx.stub.getStateByRange('', '');
        let result = await iterator.next();

        while (!result.done) {
            const strValue = Buffer.from(result.value.value.toString()).toString('utf8');
            let record;
            try {
                record = JSON.parse(strValue);
            } catch (err) {
                record = strValue;
            }
            allResults.push(record);
            result = await iterator.next();
        }

        await iterator.close();
        return JSON.stringify(allResults);
    }

    /**
     * QUERY: Full immutable audit history of a track (Org1 & Org2)
     */
    async GetTrackHistory(ctx, trackId) {
        const iterator = await ctx.stub.getHistoryForKey(trackId);
        const history = [];
        let result = await iterator.next();

        while (!result.done) {
            const tx = result.value;
            const seconds = Number(tx.timestamp.seconds.low !== undefined ? tx.timestamp.seconds.low : tx.timestamp.seconds);
            const millis = seconds * 1000 + Math.floor(tx.timestamp.nanos / 1e6);

            let value = null;
            if (tx.value && tx.value.length > 0) {
                try {
                    value = JSON.parse(tx.value.toString('utf8'));
                } catch (err) {
                    value = tx.value.toString('utf8');
                }
            }

            history.push({
                txId: tx.txId,
                timestamp: new Date(millis).toISOString(),
                isDelete: tx.isDelete,
                value,
            });

            result = await iterator.next();
        }

        await iterator.close();
        return JSON.stringify(history);
    }
}

module.exports = MusicRoyaltiesContract;
