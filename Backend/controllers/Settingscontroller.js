const pool = require('../config/db');

// GET current custom delivery rates (bike ₹/km, van ₹/km + handling fees)
exports.getRates = async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM delivery_rate_settings WHERE id = 1');
        if (!rows.length) {
            return res.status(404).json({ error: 'Delivery rate settings not found. Restart the server to auto-seed defaults.' });
        }
        res.json({ success: true, rates: rows[0] });
    } catch (err) {
        console.error('Get Rates Error:', err);
        res.status(500).json({ error: 'Failed to fetch delivery rate settings.' });
    }
};

exports.updateRates = async (req, res) => {
    try {
        const { bike_rate_per_km, van_rate_per_km } = req.body || {};

        const fields = { bike_rate_per_km, van_rate_per_km };
        const setClauses = [];
        const values = [];

        for (const [key, val] of Object.entries(fields)) {
            if (val !== undefined && val !== null && !isNaN(parseFloat(val))) {
                setClauses.push(`${key} = ?`);
                values.push(parseFloat(val));
            }
        }

        if (setClauses.length === 0) {
            return res.status(400).json({ error: 'Provide at least one of: bike_rate_per_km, van_rate_per_km.' });
        }

        await pool.query(`UPDATE delivery_rate_settings SET ${setClauses.join(', ')} WHERE id = 1`, values);

        const [rows] = await pool.query('SELECT * FROM delivery_rate_settings WHERE id = 1');
        res.json({ success: true, message: 'Delivery rates updated successfully.', rates: rows[0] });
    } catch (err) {
        console.error('Update Rates Error:', err);
        res.status(500).json({ error: 'Failed to update delivery rate settings.' });
    }
};