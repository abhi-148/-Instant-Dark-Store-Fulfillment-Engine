const express = require('express');
const router = express.Router();
const {
    processBulkOrders,
    freeVehicle,
    freeVehicleByOrderId,
    getPendingOrders,
    getOrderStatus
} = require('../controllers/orderController');

/**
 * @swagger
 * tags:
 *   - name: Orders
 *     description: Bulk order ingestion, warehouse allocation, and fleet lifecycle
 */

/**
 * @swagger
 * /api/orders/process:
 *   post:
 *     summary: Process a batch of bulk orders and allocate warehouses/vehicles
 *     tags: [Orders]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [bulk_orders]
 *             properties:
 *               bulk_orders:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [order_id, order_priority, delivery_destination, items]
 *                   properties:
 *                     order_id:
 *                       type: string
 *                       example: ORD-AHM-901
 *                     customer_name:
 *                       type: string
 *                       example: Ramesh Patel
 *                     order_priority:
 *                       type: string
 *                       enum: [HIGH, STANDARD]
 *                     delivery_destination:
 *                       type: object
 *                       properties:
 *                         address:
 *                           type: string
 *                         lat:
 *                           type: number
 *                         lng:
 *                           type: number
 *                     items:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           sku:
 *                             type: string
 *                           quantity:
 *                             type: integer
 *     responses:
 *       200:
 *         description: Orders processed. Returns summary metrics, per-order fulfillments (with order_total_inr = product value + delivery charge), fleet statuses, and pending queue.
 *       400:
 *         description: Invalid or missing bulk_orders payload.
 *       500:
 *         description: Internal server error during processing.
 */
router.post('/process', processBulkOrders);

/**
 * @swagger
 * /api/orders/vehicle/free:
 *   post:
 *     summary: Manually free a vehicle by warehouse_id + vehicle_id (auto-assigns a matching-priority pending order if one is waiting)
 *     tags: [Orders]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [warehouse_id, vehicle_id]
 *             properties:
 *               warehouse_id:
 *                 type: string
 *                 example: WH-THALTEJ
 *               vehicle_id:
 *                 type: string
 *                 example: EXPRESS-BIKE-01
 *     responses:
 *       200:
 *         description: Vehicle freed (and possibly reassigned to a pending order).
 *       400:
 *         description: Missing warehouse_id or vehicle_id.
 *       404:
 *         description: Vehicle not found at the given warehouse.
 */
router.post('/vehicle/free', freeVehicle);

/**
 * @swagger
 * /api/orders/vehicle/free-by-order:
 *   post:
 *     summary: Search by order_id to mark that order Delivered and immediately free its rider/vehicle
 *     description: Looks up whichever vehicle currently has current_order_id = order_id, marks the order delivered, frees the vehicle, and if a matching-priority order is waiting in that warehouse's pending queue, auto-dispatches it to the freed vehicle.
 *     tags: [Orders]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [order_id]
 *             properties:
 *               order_id:
 *                 type: string
 *                 example: ORD-AHM-901
 *     responses:
 *       200:
 *         description: Order marked delivered; vehicle freed (and possibly reassigned).
 *       400:
 *         description: Missing order_id.
 *       404:
 *         description: No vehicle is currently busy with the given order_id.
 */
router.post('/vehicle/free-by-order', freeVehicleByOrderId);

/**
 * @swagger
 * /api/orders/pending:
 *   get:
 *     summary: List all orders currently waiting in the pending queue (no vehicle was free)
 *     tags: [Orders]
 *     responses:
 *       200:
 *         description: List of pending orders.
 */
router.get('/pending', getPendingOrders);

/**
 * @swagger
 * /api/orders/status/{order_id}:
 *   get:
 *     summary: Get the live status of a single order (PENDING / ON_THE_WAY / DELIVERED)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: order_id
 *         required: true
 *         schema:
 *           type: string
 *         example: ORD-AHM-901
 *     responses:
 *       200:
 *         description: Order status found.
 *       404:
 *         description: Order not found in vehicles, pending queue, or delivery log.
 */
router.get('/status/:order_id', getOrderStatus);


const { checkAndUpdateTimers } = require('../controllers/orderController');

/**
 * @swagger
 * /api/orders/check-timers:
 *   get:
 *     summary: Check and auto-expire vehicle delivery timers, freeing riders once delivery time elapses
 *     tags: [Orders]
 *     responses:
 *       200:
 *         description: Successfully checked timers and updated expired vehicles to FREE status.
 *       500:
 *         description: Internal server error.
 */
router.get('/check-timers', checkAndUpdateTimers);


module.exports = router;