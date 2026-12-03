import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const DATA_DIR = path.join(__dirname, 'data');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
const REACTION_KEYS = ['love', 'fire', 'spark', 'game'];

function sanitizeStats(raw) {
  const visits = Number.isFinite(Number(raw?.visits)) && Number(raw.visits) >= 0 ? Math.floor(Number(raw.visits)) : 0;
  const reactions = {};
  for (const k of REACTION_KEYS) {
    const val = Number(raw?.reactions?.[k]);
    reactions[k] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  }
  return { visits, reactions };
}

function loadStatsSync() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      return sanitizeStats(JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')));
    }
  } catch (err) {
    console.warn('Could not parse stats file, initializing fresh stats:', err.message);
  }
  return sanitizeStats({});
}

let statsState = loadStatsSync();
let writeChain = Promise.resolve();

function persistStats(snapshot) {
  writeChain = writeChain.then(async () => {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${STATS_FILE}.tmp`;
    await fs.promises.writeFile(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
    await fs.promises.rename(tmpFile, STATS_FILE);
  }).catch((err) => {
    console.error('Failed to persist stats:', err);
  });
  return writeChain;
}

app.use(express.json({ limit: '4kb' }));

app.get('/api/firebase-config', (_req, res) => {
  res.json({
    apiKey: process.env.FIREBASE_API_KEY || '',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || 'dongdaitien.firebaseapp.com',
    projectId: process.env.FIREBASE_PROJECT_ID || 'dongdaitien',
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || 'dongdaitien.firebasestorage.app',
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
    appId: process.env.FIREBASE_APP_ID || '',
    measurementId: process.env.FIREBASE_MEASUREMENT_ID || ''
  });
});

app.get('/api/stats', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(statsState);
});

app.post('/api/stats/visit', async (_req, res) => {
  statsState = {
    ...statsState,
    visits: statsState.visits + 1
  };
  await persistStats(statsState);
  res.setHeader('Cache-Control', 'no-store');
  res.json(statsState);
});

app.post('/api/stats/react', async (req, res) => {
  const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
  if (!REACTION_KEYS.includes(key)) {
    res.status(400).json({ error: 'Invalid reaction key' });
    return;
  }
  statsState = {
    ...statsState,
    reactions: {
      ...statsState.reactions,
      [key]: (statsState.reactions[key] || 0) + 1
    }
  };
  await persistStats(statsState);
  res.setHeader('Cache-Control', 'no-store');
  res.json(statsState);
});

app.use((req, res, next) => {
  const blocked = ['/server.js', '/package.json', '/bun.lock', '/metadata.json'];
  if (
    req.path.split('/').some((seg) => seg.startsWith('.')) ||
    req.path.startsWith('/data/') ||
    req.path === '/data' ||
    blocked.includes(req.path)
  ) {
    res.status(404).end();
    return;
  }
  next();
});

app.use(express.static(__dirname, { dotfiles: 'deny' }));

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});
