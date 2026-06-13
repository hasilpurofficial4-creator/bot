const express = require('express');
const cors = require('cors');
const { makeWASocket, DisconnectReason, useMultiFileAuthState, fetchLatestBaileysVersion, proto } = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const NodeCache = require('node-cache');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const SESSION_DIR = path.join(__dirname, 'auth_info_baileys');
const TARGET_NUMBERS = ['923244643714', '923711286436']; // Normalized numbers
const HEADER_TEXT = "Powered by ZAID BWP MANAGEMENT 03299931199";

// Cache for pairing codes (expires in 5 mins)
const pairingCache = new NodeCache({ stdTTL: 300 });

if (!fs.existsSync(SESSION_DIR)) {
    fs.mkdirSync(SESSION_DIR, { recursive: true });
}

let sock;

// Helper: Cool Fonts (Unicode mapping for bold/italic style effect)
function toCoolFont(text) {
    const map = {
        'a': '𝐚', 'b': '𝐛', 'c': '𝐜', 'd': '𝐝', 'e': '𝐞', 'f': '𝐟', 'g': '𝐠', 'h': '𝐡', 'i': '𝐢', 'j': '𝐣', 'k': '𝐤', 'l': '𝐥', 'm': '𝐦', 'n': '𝐧', 'o': '𝐨', 'p': '𝐩', 'q': '𝐪', 'r': '𝐫', 's': '𝐬', 't': '𝐭', 'u': '𝐮', 'v': '𝐯', 'w': '𝐰', 'x': '𝐱', 'y': '𝐲', 'z': '𝐳',
        'A': '𝐀', 'B': '𝐁', 'C': '𝐂', 'D': '𝐃', 'E': '𝐄', 'F': '𝐅', 'G': '𝐆', 'H': '𝐇', 'I': '𝐈', 'J': '𝐉', 'K': '𝐊', 'L': '𝐋', 'M': '𝐌', 'N': '𝐍', 'O': '𝐎', 'P': '𝐏', 'Q': '𝐐', 'R': '𝐑', 'S': '𝐒', 'T': '𝐓', 'U': '𝐔', 'V': '𝐕', 'W': '𝐖', 'X': '𝐗', 'Y': '𝐘', 'Z': '𝐙',
        '0': '𝟎', '1': '𝟏', '2': '𝟐', '3': '𝟑', '4': '𝟒', '5': '𝟓', '6': '𝟔', '7': '𝟕', '8': '𝟖', '9': '𝟗'
    };
    return text.split('').map(char => map[char] || char).join('');
}

async function startSocket() {
    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        auth: state,
        printQRInTerminal: false, 
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        
        if (qr) {
            console.log("QR Code generated (scan manually if needed):", qr);
        }

        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect.error instanceof Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('Connection closed due to ', lastDisconnect.error, ', reconnecting ', shouldReconnect);
            if (shouldReconnect) {
                startSocket();
            }
        } else if (connection === 'open') {
            console.log('✅ Connected to WhatsApp!');
            const user = sock.user;
            const sessionId = `zaidashiq_${user.id.split(':')[0]}`;
            console.log(`🆔 Session ID: ${sessionId}`);
            // Optionally send session ID to admin here if needed
        }
    });

    sock.ev.on('messages.upsert', async (m) => {
        const msg = m.messages[0];
        if (!msg.message) return;
        
        const remoteJid = msg.key.remoteJid;
        const fromMe = msg.key.fromMe;
        if (fromMe) return; // Ignore self

        const text = msg.message.conversation || msg.message.extendedTextMessage?.text;
        if (!text) return;

        const lowerText = text.toLowerCase().trim();
        const senderNumber = remoteJid.split('@')[0];

        // Command Handlers
        try {
            if (lowerText === 'itemsms') {
                await sendFile(remoteJid, 'items.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            } else if (lowerText === 'itemspic') {
                await sendImage(remoteJid, 'items.png');
            } else if (lowerText === 'clippingms') {
                await sendFile(remoteJid, 'clipping.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            } else if (lowerText === 'clippingpic') {
                await sendImage(remoteJid, 'clipping.png');
            }
            // Add more categories as needed following the pattern
        } catch (err) {
            console.error("Error handling command:", err);
            await sock.sendMessage(remoteJid, { text: "Error processing request. Please try again." });
        }
    });
}

// Mock functions for sending files (Replace paths with real file paths or URLs)
async function sendFile(jid, filename, mimetype) {
    // In a real scenario, read from disk or generate dynamically
    // For demo, we send a text saying file is ready if file doesn't exist
    const filePath = path.join(__dirname, filename);
    if (fs.existsSync(filePath)) {
        await sock.sendMessage(jid, { 
            document: fs.readFileSync(filePath), 
            mimetype: mimetype, 
            fileName: filename,
            caption: HEADER_TEXT
        });
    } else {
        await sock.sendMessage(jid, { text: `📄 *${filename}* generated.\n\n${HEADER_TEXT}` });
    }
}

async function sendImage(jid, filename) {
    const filePath = path.join(__dirname, filename);
    if (fs.existsSync(filePath)) {
        await sock.sendMessage(jid, { 
            image: fs.readFileSync(filePath), 
            caption: `🖼️ *${filename}*\n\n${HEADER_TEXT}`
        });
    } else {
        await sock.sendMessage(jid, { text: `🖼️ *${filename}* generated.\n\n${HEADER_TEXT}` });
    }
}

// API Endpoint to Trigger Pairing
app.post('/api/pair', async (req, res) => {
    const { phoneNumber } = req.body;
    
    if (!phoneNumber) {
        return res.status(400).json({ error: 'Phone number is required' });
    }

    if (!sock || !sock.authState.creds.registered) {
        // If not connected, try to start socket first
        if(!sock) await startSocket();
    }

    try {
        // Request pairing code
        const code = await sock.requestPairingCode(phoneNumber.replace('+', '').replace(/[^0-9]/g, ''));
        
        if (code) {
            console.log(`Pairing code for ${phoneNumber}: ${code}`);
            // Store code temporarily to verify if needed, or just return it
            res.json({ success: true, code: code, message: "Enter this code in your WhatsApp Linked Devices section." });
        } else {
            res.status(500).json({ error: "Failed to generate pairing code" });
        }
    } catch (error) {
        console.error("Pairing error:", error);
        res.status(500).json({ error: error.message || "Connection failed" });
    }
});

// API Endpoint to Send Message (Called from Vercel when entry added)
app.post('/api/send', async (req, res) => {
    const { message, entryData } = req.body;
    
    if (!sock || !sock.authState.creds.registered) {
        return res.status(503).json({ error: 'WhatsApp not connected' });
    }

    const time = new Date().toLocaleString('en-US', { timeZone: 'Asia/Karachi' });
    
    // Format message with cool fonts
    let formattedMsg = `⏰ *Time:* ${time}\n\n`;
    
    // Apply cool font to the main content if possible, otherwise standard bold
    // Since full unicode mapping for dynamic text is heavy, we wrap key parts
    formattedMsg += `📝 *New Entry Added:*\n${toCoolFont(message || JSON.stringify(entryData))}\n\n`;
    formattedMsg += `_${HEADER_TEXT}_`;

    try {
        for (const num of TARGET_NUMBERS) {
            const jid = `${num}@s.whatsapp.net`;
            await sock.sendMessage(jid, { text: formattedMsg });
            console.log(`Sent message to ${num}`);
        }
        res.json({ success: true, message: 'Messages sent successfully' });
    } catch (error) {
        console.error("Send error:", error);
        res.status(500).json({ error: 'Failed to send messages' });
    }
});

// Start Server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    startSocket();
});
