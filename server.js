const express = require('express');
const Database = require('better-sqlite3');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const HOTELS_FILE = path.join(DATA_DIR, 'hotels.json');
const DB_FILE = path.join(DATA_DIR, 'visits.db');

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const db = new Database(DB_FILE);
db.exec(`
  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id TEXT NOT NULL,
    hotel_name TEXT NOT NULL,
    address TEXT,
    area TEXT NOT NULL,
    visit_date TEXT NOT NULL,
    visit_time TEXT NOT NULL,
    photo_path TEXT NOT NULL,
    gps_lat REAL NOT NULL,
    gps_lng REAL NOT NULL,
    hotel_lat REAL NOT NULL,
    hotel_lng REAL NOT NULL,
    distance_m REAL NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

function loadHotels() {
  return JSON.parse(fs.readFileSync(HOTELS_FILE, 'utf8'));
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname) || '.jpg';
      cb(null, `visit_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const app = express();
app.use(express.json());
app.use('/uploads', express.static(UPLOADS_DIR));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/areas', (req, res) => {
  const hotels = loadHotels();
  const counts = {};
  for (const h of hotels) counts[h.area] = (counts[h.area] || 0) + 1;
  const areas = Object.keys(counts)
    .sort()
    .map((area) => ({ area, count: counts[area] }));
  res.json(areas);
});

app.get('/api/hotels', (req, res) => {
  const { area } = req.query;
  let hotels = loadHotels();
  if (area) hotels = hotels.filter((h) => h.area === area);

  const visitedIds = new Set(
    db.prepare('SELECT DISTINCT hotel_id FROM visits').all().map((r) => r.hotel_id)
  );

  const result = hotels.map((h) => ({
    ...h,
    status: visitedIds.has(h.id) ? 'Visited' : 'Pending',
  }));
  res.json(result);
});

app.get('/api/hotels/:id', (req, res) => {
  const hotels = loadHotels();
  const hotel = hotels.find((h) => h.id === req.params.id);
  if (!hotel) return res.status(404).json({ error: 'Hotel not found' });
  res.json(hotel);
});

app.post('/api/visits', upload.single('photo'), (req, res) => {
  try {
    const { hotelId, lat, lng } = req.body;
    if (!hotelId || !lat || !lng || !req.file) {
      return res.status(400).json({ error: 'Missing hotelId, lat, lng, or photo' });
    }
    const hotels = loadHotels();
    const hotel = hotels.find((h) => h.id === hotelId);
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });

    const gpsLat = parseFloat(lat);
    const gpsLng = parseFloat(lng);
    const distance = haversineMeters(gpsLat, gpsLng, hotel.lat, hotel.lng);
    const status = distance <= 500 ? 'Verified' : 'Flagged';

    const now = new Date();
    const visitDate = now.toISOString().slice(0, 10);
    const visitTime = now.toTimeString().slice(0, 8);

    const stmt = db.prepare(`
      INSERT INTO visits (hotel_id, hotel_name, address, area, visit_date, visit_time, photo_path, gps_lat, gps_lng, hotel_lat, hotel_lng, distance_m, status)
      VALUES (@hotel_id, @hotel_name, @address, @area, @visit_date, @visit_time, @photo_path, @gps_lat, @gps_lng, @hotel_lat, @hotel_lng, @distance_m, @status)
    `);
    const info = stmt.run({
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      address: hotel.address,
      area: hotel.area,
      visit_date: visitDate,
      visit_time: visitTime,
      photo_path: `/uploads/${req.file.filename}`,
      gps_lat: gpsLat,
      gps_lng: gpsLng,
      hotel_lat: hotel.lat,
      hotel_lng: hotel.lng,
      distance_m: Math.round(distance),
      status,
    });

    res.json({
      id: info.lastInsertRowid,
      status,
      distanceMeters: Math.round(distance),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save visit' });
  }
});

app.get('/api/visits', (req, res) => {
  const { from, to, area } = req.query;
  let query = 'SELECT * FROM visits WHERE 1=1';
  const params = [];
  if (from) {
    query += ' AND visit_date >= ?';
    params.push(from);
  }
  if (to) {
    query += ' AND visit_date <= ?';
    params.push(to);
  }
  if (area) {
    query += ' AND area = ?';
    params.push(area);
  }
  query += ' ORDER BY visit_date DESC, visit_time DESC';
  const rows = db.prepare(query).all(...params);
  res.json(rows);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
