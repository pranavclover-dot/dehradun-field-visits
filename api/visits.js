const { formidable } = require('formidable');
const fs = require('fs');
const { loadHotels, haversineMeters } = require('../lib/hotels');
const { getSupabase } = require('../lib/supabase');

const BUCKET = 'visit-photos';

module.exports = async (req, res) => {
  if (req.method === 'GET') return handleList(req, res);
  if (req.method === 'POST') return handleCreate(req, res);
  res.status(405).json({ error: 'Method not allowed' });
};

async function handleList(req, res) {
  const { from, to, area } = req.query;
  const supabase = getSupabase();
  let query = supabase.from('visits').select('*').order('visit_date', { ascending: false }).order('visit_time', { ascending: false });
  if (from) query = query.gte('visit_date', from);
  if (to) query = query.lte('visit_date', to);
  if (area) query = query.eq('area', area);

  const { data, error } = await query;
  if (error) {
    console.error(error);
    return res.status(500).json({ error: 'Failed to load visits' });
  }
  res.status(200).json(data);
}

async function handleCreate(req, res) {
  try {
    const form = formidable({ maxFileSize: 15 * 1024 * 1024 });
    const [fields, files] = await form.parse(req);

    const hotelId = fields.hotelId?.[0];
    const lat = fields.lat?.[0];
    const lng = fields.lng?.[0];
    const photo = files.photo?.[0];

    if (!hotelId || !lat || !lng || !photo) {
      return res.status(400).json({ error: 'Missing hotelId, lat, lng, or photo' });
    }

    const hotels = loadHotels();
    const hotel = hotels.find((h) => h.id === hotelId);
    if (!hotel) return res.status(404).json({ error: 'Hotel not found' });

    const gpsLat = parseFloat(lat);
    const gpsLng = parseFloat(lng);
    const distance = haversineMeters(gpsLat, gpsLng, hotel.lat, hotel.lng);
    const status = distance <= 500 ? 'Verified' : 'Flagged';

    const supabase = getSupabase();
    const ext = (photo.originalFilename || '.jpg').split('.').pop();
    const fileName = `visit_${Date.now()}_${Math.round(Math.random() * 1e6)}.${ext}`;
    const fileBuffer = fs.readFileSync(photo.filepath);

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(fileName, fileBuffer, { contentType: photo.mimetype || 'image/jpeg' });
    if (uploadError) {
      console.error(uploadError);
      return res.status(500).json({ error: 'Failed to upload photo' });
    }
    const { data: publicUrlData } = supabase.storage.from(BUCKET).getPublicUrl(fileName);
    const photoUrl = publicUrlData.publicUrl;

    const now = new Date();
    const visitDate = now.toISOString().slice(0, 10);
    const visitTime = now.toTimeString().slice(0, 8);

    const { data: inserted, error: insertError } = await supabase
      .from('visits')
      .insert({
        hotel_id: hotel.id,
        hotel_name: hotel.name,
        address: hotel.address,
        area: hotel.area,
        visit_date: visitDate,
        visit_time: visitTime,
        photo_url: photoUrl,
        gps_lat: gpsLat,
        gps_lng: gpsLng,
        hotel_lat: hotel.lat,
        hotel_lng: hotel.lng,
        distance_m: Math.round(distance),
        status,
      })
      .select()
      .single();

    if (insertError) {
      console.error(insertError);
      return res.status(500).json({ error: 'Failed to save visit' });
    }

    res.status(200).json({
      id: inserted.id,
      status,
      distanceMeters: Math.round(distance),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save visit' });
  }
}
