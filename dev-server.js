const express = require('express');
const path = require('path');

const areasHandler = require('./api/areas');
const hotelsHandler = require('./api/hotels');
const visitsHandler = require('./api/visits');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

app.all('/api/areas', (req, res) => areasHandler(req, res));
app.all('/api/hotels', (req, res) => hotelsHandler(req, res));
app.all('/api/visits', (req, res) => visitsHandler(req, res));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Dev server running at http://localhost:${PORT}`);
});
