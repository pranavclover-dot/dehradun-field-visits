const { loadHotels } = require('../lib/hotels');

module.exports = async (req, res) => {
  const hotels = loadHotels();
  const counts = {};
  for (const h of hotels) counts[h.area] = (counts[h.area] || 0) + 1;
  const areas = Object.keys(counts)
    .sort()
    .map((area) => ({ area, count: counts[area] }));
  res.status(200).json(areas);
};
