const { loadHotels } = require('../lib/hotels');
const { getSupabase } = require('../lib/supabase');

module.exports = async (req, res) => {
  const { area } = req.query;
  let hotels = loadHotels();
  if (area) hotels = hotels.filter((h) => h.area === area);

  const supabase = getSupabase();
  const { data, error } = await supabase.from('visits').select('hotel_id');
  if (error) {
    console.error(error);
    return res.status(500).json({ error: 'Failed to load visit status' });
  }
  const visitedIds = new Set(data.map((r) => r.hotel_id));

  const result = hotels.map((h) => ({
    ...h,
    status: visitedIds.has(h.id) ? 'Visited' : 'Pending',
  }));
  res.status(200).json(result);
};
