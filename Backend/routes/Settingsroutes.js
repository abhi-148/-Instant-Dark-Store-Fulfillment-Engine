const express = require('express');
const router = express.Router();
const { getRates, updateRates } = require('../controllers/settingsController');

/**
 * @swagger
 * tags:
 *   - name: Settings
 *     description: Custom delivery charge configuration (bike ₹/km, van ₹/km, handling fees)
 */

/**
 * @swagger
 * /api/settings/rates:
 *   get:
 *     summary: Get the current custom delivery rates
 *     tags: [Settings]
 *     responses:
 *       200:
 *         description: Current rate settings.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 rates:
 *                   type: object
 *                   properties:
 *                     bike_rate_per_km:
 *                       type: number
 *                       example: 8.00
 *                     van_rate_per_km:
 *                       type: number
 *                       example: 15.00
 *                     bike_handling_fee:
 *                       type: number
 *                       example: 25.00
 *                     van_handling_fee:
 *                       type: number
 *                       example: 50.00
 */
router.get('/rates', getRates);

/**
 * @swagger
 * /api/settings/rates:
 *   put:
 *     summary: Update custom delivery rates (any subset of fields)
 *     description: These rates are used immediately by /api/orders/process and /api/orders/vehicle/free(-by-order) to compute each order's delivery charge, which is added into order_total_inr.
 *     tags: [Settings]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               bike_rate_per_km:
 *                 type: number
 *                 example: 8.00
 *               van_rate_per_km:
 *                 type: number
 *                 example: 15.00
 *               bike_handling_fee:
 *                 type: number
 *                 example: 25.00
 *               van_handling_fee:
 *                 type: number
 *                 example: 50.00
 *     responses:
 *       200:
 *         description: Rates updated successfully.
 *       400:
 *         description: No valid fields provided.
 */
router.put('/rates', updateRates);

module.exports = router;