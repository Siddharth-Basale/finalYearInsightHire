import { Router } from 'express';

const router = Router();

// In-memory storage for transcriptions
// In production, this should be replaced with a database
const transcriptions = [];
const mediaStatuses = [];

// POST /api/transcription - Store a new transcription
router.post('/', async (req, res, next) => {
    try {
        const { transcript, sender, senderName, timestamp, socketId } = req.body;

        if (!transcript || !sender) {
            return res.status(400).json({ error: 'transcript and sender are required' });
        }

        const transcription = {
            id: transcriptions.length + 1,
            transcript: transcript.trim(),
            sender: sender.toLowerCase(),
            senderName: senderName || (sender === 'candidate' ? 'Candidate' : 'Interviewer'),
            timestamp: timestamp || new Date().toISOString(),
            socketId: socketId || null,
        };

        transcriptions.push(transcription);
        
        
        return res.status(201).json(transcription);
    } catch (err) {
        return next(err);
    }
});

// GET /api/transcriptions/all - Get all transcriptions
router.get('/all', async (req, res, next) => {
    try {
        // Return transcriptions sorted by timestamp
        const sorted = [...transcriptions].sort((a, b) => 
            new Date(a.timestamp) - new Date(b.timestamp)
        );
        return res.json(sorted);
    } catch (err) {
        return next(err);
    }
});

// POST /api/transcriptions/clear - Clear all transcriptions
router.post('/clear', async (req, res, next) => {
    try {
        const count = transcriptions.length;
        transcriptions.length = 0; // Clear array
        return res.json({ status: 'cleared', count });
    } catch (err) {
        return next(err);
    }
});

// POST /api/transcriptions/media-status - upsert participant media status
router.post('/media-status', async (req, res, next) => {
    try {
        const {
            roomName,
            socketId,
            senderName,
            audioMuted = false,
            videoMuted = false,
            timestamp,
        } = req.body;

        if (!roomName || !socketId || !senderName) {
            return res.status(400).json({ error: 'roomName, socketId and senderName are required' });
        }

        const normalizedRoom = roomName.trim().toLowerCase();
        const normalizedSocket = String(socketId).trim();
        const key = `${normalizedRoom}:${normalizedSocket}`;

        const status = {
            key,
            roomName: normalizedRoom,
            socketId: normalizedSocket,
            senderName: senderName.trim(),
            audioMuted: Boolean(audioMuted),
            videoMuted: Boolean(videoMuted),
            timestamp: timestamp || new Date().toISOString(),
        };

        const index = mediaStatuses.findIndex((item) => item.key === key);
        if (index >= 0) {
            mediaStatuses[index] = status;
        } else {
            mediaStatuses.push(status);
        }

        return res.status(201).json(status);
    } catch (err) {
        return next(err);
    }
});

// GET /api/transcriptions/media-status?roomName=... - list media status for room
router.get('/media-status', async (req, res, next) => {
    try {
        const roomName = (req.query.roomName || '').toString().trim().toLowerCase();
        if (!roomName) {
            return res.status(400).json({ error: 'roomName query param is required' });
        }

        const statuses = mediaStatuses
            .filter((item) => item.roomName === roomName)
            .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

        return res.json({ statuses });
    } catch (err) {
        return next(err);
    }
});

export default router;
