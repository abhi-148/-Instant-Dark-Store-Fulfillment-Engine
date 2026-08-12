const pool = require('../config/db');

function calculateDistance(lat1, lon1, lat2, lon2) {
    if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
    const toRad = x => x * Math.PI / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return parseFloat((R * c).toFixed(2));
}

async function getRates() {
    const [rows] = await pool.query('SELECT * FROM delivery_rate_settings WHERE id = 1');
    if (!rows.length) {
        return { bike_rate_per_km: 8, van_rate_per_km: 15 };
    }
    return {
        bike_rate_per_km: parseFloat(rows[0].bike_rate_per_km),
        van_rate_per_km: parseFloat(rows[0].van_rate_per_km)
    };
}

function tripCostFor(isHigh, roundTripDist, rates) {
    const perKmRate = isHigh ? rates.bike_rate_per_km : rates.van_rate_per_km;
    return parseFloat((roundTripDist * perKmRate).toFixed(2));
}

// Shared: given an array of {sku, quantity}, look up each product's price/weight
// and return the per-line breakdown + total value. Used both when an order is
// fulfilled immediately (processBulkOrders) and when a pending order gets
// auto-dispatched later (freeAndReassignVehicle) — keeps both paths consistent.
async function buildItemsFulfilled(items) {
    const itemsFulfilledDetails = [];
    let itemsTotalValue = 0;

    for (const item of items) {
        const [prodRows] = await pool.query('SELECT name, price_inr, weight_kg FROM products WHERE sku = ?', [item.sku]);
        const prod = prodRows[0] || { name: 'Item', price_inr: 100, weight_kg: 0.5 };
        const lineTotal = parseFloat((prod.price_inr * (item.quantity || 1)).toFixed(2));
        itemsTotalValue += lineTotal;
        itemsFulfilledDetails.push({
            sku: item.sku,
            qty: item.quantity || 1,
            unit_price_inr: parseFloat(prod.price_inr),
            total_weight_kg: parseFloat((prod.weight_kg * (item.quantity || 1)).toFixed(2))
        });
    }

    return { itemsFulfilledDetails, itemsTotalValue: parseFloat(itemsTotalValue.toFixed(2)) };
}

const processedOrderIds = new Set();

exports.processBulkOrders = async (req, res) => {
    try {
        const { bulk_orders } = req.body || {};
        if (!bulk_orders || !Array.isArray(bulk_orders) || bulk_orders.length === 0) {
            return res.status(400).json({ error: 'Invalid or missing bulk_orders array in JSON payload.' });
        }

        for (const order of bulk_orders) {
            if (!order.order_id) {
                return res.status(400).json({ error: 'Every order must contain a valid order_id.' });
            }
            if (processedOrderIds.has(order.order_id)) {
                return res.status(400).json({ error: `Order ID '${order.order_id}' has already been processed.` });
            }
        }

        const rates = await getRates();
        const sortedOrders = bulk_orders.sort((a, b) => (a.order_priority === 'HIGH' ? -1 : 1));
        const [warehouses] = await pool.query('SELECT * FROM warehouses');

        let fulfilledHigh = 0;
        let fulfilledStandard = 0;
        let totalDistance = 0;
        let totalCost = 0;
        let totalOrderValue = 0;
        const definedFulfillments = [];

        for (const order of sortedOrders) {
            if (!order.items || !Array.isArray(order.items) || !order.delivery_destination) {
                continue;
            }

            const isHigh = order.order_priority === 'HIGH';
            const vehicleTypeFilter = isHigh ? 'EXPRESS-BIKE' : 'VAN';

            const scoredWarehouses = warehouses.map(wh => ({
                ...wh,
                distance: calculateDistance(wh.lat, wh.lng, order.delivery_destination.lat, order.delivery_destination.lng)
            })).sort((a, b) => a.distance - b.distance);

            // CHANGED: an order is pinned to its SINGLE nearest warehouse only —
            // there is no more "fall through to the next-nearest hub" behaviour.
            // If the nearest hub is out of stock or has no free matching vehicle
            // right now, the order goes straight to that same hub's pending
            // queue and waits there. It will never be silently routed to a
            // different (farther) warehouse.
            const nearestWarehouse = scoredWarehouses[0];

            let bestWarehouse = null;
            let minDistance = nearestWarehouse.distance;
            let selectedVehicle = null;

            let hasStock = true;
            for (const item of order.items) {
                const [stockRows] = await pool.query(
                    'SELECT stock FROM warehouse_stock WHERE warehouse_id = ? AND sku = ?',
                    [nearestWarehouse.warehouse_id, item.sku]
                );
                if (!stockRows.length || stockRows[0].stock < (item.quantity || 1)) {
                    hasStock = false;
                    break;
                }
            }

            if (hasStock) {
                const [vehRows] = await pool.query(
                    'SELECT vehicle_id FROM vehicles WHERE warehouse_id = ? AND vehicle_type = ? AND status = "FREE" LIMIT 1',
                    [nearestWarehouse.warehouse_id, vehicleTypeFilter]
                );

                if (vehRows.length > 0) {
                    bestWarehouse = nearestWarehouse;
                    selectedVehicle = vehRows[0].vehicle_id;
                }
                // No free vehicle at the nearest hub -> stays pending at this
                // SAME hub. We deliberately do NOT check any other warehouse.
            }
            // No stock at the nearest hub -> also stays pending at this same
            // hub (order is never rerouted elsewhere).

            processedOrderIds.add(order.order_id);
            let tripCost = 0;
            let roundTripDist = 0;
            let travelMins = 0;
            let totalBusyMins = 0;
            let freeTimeIso = null;

            if (bestWarehouse && selectedVehicle) {
                roundTripDist = parseFloat((minDistance * 2).toFixed(2));
                travelMins = parseFloat(((minDistance / 30) * 60).toFixed(1));
                totalBusyMins = Math.max(10, Math.round((travelMins * 2) + 15));

                const freeTimeMs = Date.now() + (totalBusyMins * 60000);
                const freeTimeDate = new Date(freeTimeMs);
                const nextFreeTimeMysql = freeTimeDate.toISOString().slice(0, 19).replace('T', ' ');
                freeTimeIso = freeTimeDate.toISOString();

                await pool.query(
                    'UPDATE vehicles SET status = "BUSY", next_free_time = ?, current_order_id = ? WHERE warehouse_id = ? AND vehicle_id = ?',
                    [nextFreeTimeMysql, order.order_id, bestWarehouse.warehouse_id, selectedVehicle]
                );

                for (const item of order.items) {
                    await pool.query(
                        'UPDATE warehouse_stock SET stock = stock - ? WHERE warehouse_id = ? AND sku = ?',
                        [item.quantity || 1, bestWarehouse.warehouse_id, item.sku]
                    );
                }

                tripCost = tripCostFor(isHigh, roundTripDist, rates);
                totalDistance += roundTripDist;
                totalCost += tripCost;

                if (isHigh) fulfilledHigh++; else fulfilledStandard++;
            } else {
                // Pinned to the nearest hub, waiting for a matching-priority
                // rider to free up there (see freeAndReassignVehicle).
                await pool.query(
                    'INSERT IGNORE INTO pending_orders (order_id, customer_name, order_priority, delivery_address, lat, lng, items_json, warehouse_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    [order.order_id, order.customer_name, order.order_priority, order.delivery_destination.address, order.delivery_destination.lat, order.delivery_destination.lng, JSON.stringify(order.items), nearestWarehouse.warehouse_id]
                );
            }

            const { itemsFulfilledDetails, itemsTotalValue } = await buildItemsFulfilled(order.items);

            // Order total = product value + delivery/trip charge (0 while still pending).
            const orderTotalInr = parseFloat((itemsTotalValue + tripCost).toFixed(2));
            totalOrderValue += orderTotalInr;

            const assignedWh = bestWarehouse || nearestWarehouse;

            definedFulfillments.push({
                order_id: order.order_id,
                customer_name: order.customer_name || 'Valued Customer',
                order_priority: order.order_priority || 'STANDARD',
                customer_address: order.delivery_destination.address || 'Ahmedabad',
                 customer_lat: order.delivery_destination.lat,      // ADDED
    customer_lng: order.delivery_destination.lng, 
                defined_warehouse: {
                    warehouse_id: assignedWh.warehouse_id,
                    warehouse_name: assignedWh.warehouse_name,
                    warehouse_lat: parseFloat(assignedWh.lat),
                    warehouse_lng: parseFloat(assignedWh.lng)
                },
                items_fulfilled: itemsFulfilledDetails,
                items_total_inr: itemsTotalValue,
                vehicle_assigned: selectedVehicle || 'PENDING-QUEUE',
                vehicle_lifecycle: {
                    one_way_distance_km: minDistance === Infinity ? 0 : minDistance,
                    round_trip_distance_km: roundTripDist,
                    outbound_delivery_mins: travelMins,
                    return_to_warehouse_mins: travelMins,
                    total_busy_time_mins: totalBusyMins,
                    vehicle_next_free_time: freeTimeIso || null,
                    roundtrip_cost_inr: tripCost
                },
                order_total_inr: orderTotalInr
            });
        }

        const [allVehicles] = await pool.query('SELECT * FROM vehicles');
        const [pendingList] = await pool.query('SELECT * FROM pending_orders WHERE status = "PENDING"');

        res.json({
            solution_id: `SOL-FAST-FULFILLMENT-${Math.floor(Math.random() * 9000 + 1000)}`,
            summary_metrics: {
                total_orders_processed: definedFulfillments.length,
                high_priority_fulfilled: fulfilledHigh,
                standard_priority_fulfilled: fulfilledStandard,
                total_roundtrip_distance_km: parseFloat(totalDistance.toFixed(2)),
                total_fulfillment_cost_inr: parseFloat(totalCost.toFixed(2)),
                total_order_value_inr: parseFloat(totalOrderValue.toFixed(2))
            },
            defined_warehouse_fulfillments: definedFulfillments,
            fleet_statuses: allVehicles,
            pending_orders: pendingList
        });

    } catch (err) {
        console.error('Processing Error:', err);
        res.status(500).json({ error: 'Internal Server Error during order processing.' });
    }
};

// Fetch Pending Orders API
exports.getPendingOrders = async (req, res) => {
    try {
        const [pendingList] = await pool.query('SELECT * FROM pending_orders WHERE status = "PENDING"');
        res.json({ success: true, pending_orders: pendingList });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch pending orders.' });
    }
};

// Shared logic: free a specific vehicle, log the delivered order (if any),
// and auto-assign the next matching-priority pending order from the SAME
// warehouse (HIGH priority orders only go to EXPRESS-BIKE, STANDARD only to VAN).
// This was already warehouse-scoped and needed no change: a rider freeing up
// at Vaishnodevi can only ever pick up a pending order that is pinned to
// Vaishnodevi.
// Called from BOTH the manual "Free Rider" endpoints AND checkAndUpdateTimers
// (automatic expiry) so pending orders dispatch the same way either path.
async function freeAndReassignVehicle(warehouse_id, vehicle_id, deliveredOrderId) {
    const [vehRows] = await pool.query(
        'SELECT * FROM vehicles WHERE warehouse_id = ? AND vehicle_id = ?',
        [warehouse_id, vehicle_id]
    );
    if (!vehRows.length) {
        return { notFound: true };
    }
    const vehicle = vehRows[0];
    const finalDeliveredOrderId = deliveredOrderId || vehicle.current_order_id || null;

    if (finalDeliveredOrderId) {
        await pool.query(
            'INSERT INTO delivery_log (order_id, vehicle_id, warehouse_id) VALUES (?, ?, ?)',
            [finalDeliveredOrderId, vehicle_id, warehouse_id]
        );
        // If this order was still sitting in pending_orders, mark it fulfilled too.
        await pool.query(
            'UPDATE pending_orders SET status = "FULFILLED" WHERE order_id = ? AND status = "PENDING"',
            [finalDeliveredOrderId]
        );
    }

    const matchingPriority = vehicle.vehicle_type === 'EXPRESS-BIKE' ? 'HIGH' : 'STANDARD';
    const [pendingRows] = await pool.query(
        'SELECT * FROM pending_orders WHERE warehouse_id = ? AND status = "PENDING" AND order_priority = ? ORDER BY created_at ASC LIMIT 1',
        [warehouse_id, matchingPriority]
    );

    let assignedNewOrder = null;
    let newOrderDetails = null;

    if (pendingRows.length > 0) {
        const pendingOrder = pendingRows[0];
        const rates = await getRates();
        const isHigh = matchingPriority === 'HIGH';

        const [whRows] = await pool.query('SELECT * FROM warehouses WHERE warehouse_id = ?', [warehouse_id]);
        const wh = whRows[0];
        const oneWayDist = calculateDistance(wh.lat, wh.lng, pendingOrder.lat, pendingOrder.lng);
        const roundTripDist = parseFloat((oneWayDist * 2).toFixed(2));
        const travelMins = parseFloat(((oneWayDist / 30) * 60).toFixed(1));
        const totalBusyMins = Math.max(10, Math.round((travelMins * 2) + 15));
        const tripCost = tripCostFor(isHigh, roundTripDist, rates);

        const freeTimeMs = Date.now() + (totalBusyMins * 60000);
        const freeTimeDate = new Date(freeTimeMs);
        const nextFreeTimeMysql = freeTimeDate.toISOString().slice(0, 19).replace('T', ' ');

        // Deduct stock now that this pending order is finally being dispatched.
        const items = JSON.parse(pendingOrder.items_json || '[]');
        for (const item of items) {
            await pool.query(
                'UPDATE warehouse_stock SET stock = stock - ? WHERE warehouse_id = ? AND sku = ?',
                [item.quantity || 1, warehouse_id, item.sku]
            );
        }

        await pool.query(
            'UPDATE vehicles SET status = "BUSY", next_free_time = ?, current_order_id = ? WHERE warehouse_id = ? AND vehicle_id = ?',
            [nextFreeTimeMysql, pendingOrder.order_id, warehouse_id, vehicle_id]
        );
        await pool.query('UPDATE pending_orders SET status = "DISPATCHED" WHERE order_id = ?', [pendingOrder.order_id]);

        assignedNewOrder = pendingOrder.order_id;

        // Build the SAME shape as a fresh fulfillment from /process, so the
        // frontend can drop this straight into its fulfillments list and the
        // card transitions from "PENDING" to "ON THE WAY" with real data.
        const { itemsFulfilledDetails, itemsTotalValue } = await buildItemsFulfilled(items);
        const orderTotalInr = parseFloat((itemsTotalValue + tripCost).toFixed(2));

        newOrderDetails = {
            order_id: pendingOrder.order_id,
            customer_name: pendingOrder.customer_name,
            order_priority: pendingOrder.order_priority,
            customer_address: pendingOrder.delivery_address,
             customer_lat: pendingOrder.lat,      // ADDED
    customer_lng: pendingOrder.lng, 
            defined_warehouse: {
                warehouse_id: wh.warehouse_id,
                warehouse_name: wh.warehouse_name,
                warehouse_lat: parseFloat(wh.lat),
                warehouse_lng: parseFloat(wh.lng)
            },
            items_fulfilled: itemsFulfilledDetails,
            items_total_inr: itemsTotalValue,
            vehicle_assigned: vehicle_id,
            vehicle_lifecycle: {
                one_way_distance_km: oneWayDist,
                round_trip_distance_km: roundTripDist,
                outbound_delivery_mins: travelMins,
                return_to_warehouse_mins: travelMins,
                total_busy_time_mins: totalBusyMins,
                vehicle_next_free_time: freeTimeDate.toISOString(),
                roundtrip_cost_inr: tripCost
            },
            order_total_inr: orderTotalInr
        };
    } else {
        // No matching pending order waiting -> simply free the vehicle.
        await pool.query(
            'UPDATE vehicles SET status = "FREE", next_free_time = NULL, current_order_id = NULL WHERE warehouse_id = ? AND vehicle_id = ?',
            [warehouse_id, vehicle_id]
        );
    }

    return { notFound: false, deliveredOrderId: finalDeliveredOrderId, assignedNewOrder, newOrderDetails };
}

// Free vehicle (by warehouse_id + vehicle_id) and auto-assign a matching
// priority pending order from the same warehouse, if one is waiting.
exports.freeVehicle = async (req, res) => {
    try {
        const { warehouse_id, vehicle_id } = req.body;
        if (!warehouse_id || !vehicle_id) {
            return res.status(400).json({ error: 'warehouse_id and vehicle_id are required.' });
        }

        const result = await freeAndReassignVehicle(warehouse_id, vehicle_id, null);
        if (result.notFound) {
            return res.status(404).json({ error: `Vehicle '${vehicle_id}' not found at warehouse '${warehouse_id}'.` });
        }

        const [allVehicles] = await pool.query('SELECT * FROM vehicles');
        const [pendingList] = await pool.query('SELECT * FROM pending_orders WHERE status = "PENDING"');

        res.json({
            success: true,
            message: result.assignedNewOrder
                ? `Vehicle ${vehicle_id} freed and automatically assigned to pending order ${result.assignedNewOrder}!`
                : `Vehicle ${vehicle_id} is now FREE.`,
            delivered_order: result.deliveredOrderId,
            assigned_order: result.assignedNewOrder,
            new_order_details: result.newOrderDetails,
            fleet_statuses: allVehicles,
            pending_orders: pendingList
        });
    } catch (err) {
        console.error('Free Vehicle Error:', err);
        res.status(500).json({ error: 'Failed to update vehicle status.' });
    }
};

// Search by order_id (instead of warehouse/vehicle) to mark an in-progress
// order "Delivered" and immediately free up its rider/vehicle. If another
// matching-priority order is waiting in the same warehouse's pending queue,
// it is auto-dispatched to the now-free vehicle.
exports.freeVehicleByOrderId = async (req, res) => {
    try {
        const { order_id } = req.body;
        if (!order_id) {
            return res.status(400).json({ error: 'order_id is required.' });
        }

        const [vehRows] = await pool.query(
            'SELECT * FROM vehicles WHERE current_order_id = ? LIMIT 1',
            [order_id]
        );

        if (!vehRows.length) {
            return res.status(404).json({ error: `No vehicle is currently BUSY with order '${order_id}'. It may already be delivered, still pending, or the order_id is invalid.` });
        }

        const vehicle = vehRows[0];
        const result = await freeAndReassignVehicle(vehicle.warehouse_id, vehicle.vehicle_id, order_id);

        const [allVehicles] = await pool.query('SELECT * FROM vehicles');
        const [pendingList] = await pool.query('SELECT * FROM pending_orders WHERE status = "PENDING"');

        res.json({
            success: true,
            message: result.assignedNewOrder
                ? `Order ${order_id} marked DELIVERED. Rider ${vehicle.vehicle_id} freed and immediately assigned to pending order ${result.assignedNewOrder}!`
                : `Order ${order_id} marked DELIVERED. Rider ${vehicle.vehicle_id} is now FREE.`,
            delivered_order: order_id,
            vehicle_id: vehicle.vehicle_id,
            warehouse_id: vehicle.warehouse_id,
            assigned_order: result.assignedNewOrder,
            new_order_details: result.newOrderDetails,
            fleet_statuses: allVehicles,
            pending_orders: pendingList
        });
    } catch (err) {
        console.error('Free Vehicle By Order Error:', err);
        res.status(500).json({ error: 'Failed to mark order delivered / free vehicle.' });
    }
};

// Look up which vehicle (if any) is currently handling a given order_id,
// plus whether it's PENDING (no vehicle yet) or BUSY (out for delivery).
exports.getOrderStatus = async (req, res) => {
    try {
        const { order_id } = req.params;
        if (!order_id) {
            return res.status(400).json({ error: 'order_id is required.' });
        }

        const [vehRows] = await pool.query('SELECT * FROM vehicles WHERE current_order_id = ? LIMIT 1', [order_id]);
        if (vehRows.length) {
            return res.json({ success: true, status: 'ON_THE_WAY', vehicle: vehRows[0] });
        }

        const [pendingRows] = await pool.query('SELECT * FROM pending_orders WHERE order_id = ? AND status = "PENDING"', [order_id]);
        if (pendingRows.length) {
            return res.json({ success: true, status: 'PENDING', pending_order: pendingRows[0] });
        }

        const [logRows] = await pool.query('SELECT * FROM delivery_log WHERE order_id = ? ORDER BY delivered_at DESC LIMIT 1', [order_id]);
        if (logRows.length) {
            return res.json({ success: true, status: 'DELIVERED', delivery_log: logRows[0] });
        }

        res.status(404).json({ success: false, error: `Order '${order_id}' not found in vehicles, pending queue, or delivery log.` });
    } catch (err) {
        console.error('Get Order Status Error:', err);
        res.status(500).json({ error: 'Failed to fetch order status.' });
    }
};


// Check for expired vehicle timers AND auto-dispatch any matching pending
// order the moment a vehicle frees up — same reassignment logic the manual
// "Free Rider" button uses, just triggered by the clock instead of a click.
exports.checkAndUpdateTimers = async (req, res) => {
    try {
        const nowMysql = new Date().toISOString().slice(0, 19).replace('T', ' ');

        const [expiredVehicles] = await pool.query(
            'SELECT * FROM vehicles WHERE status = "BUSY" AND next_free_time IS NOT NULL AND next_free_time <= ?',
            [nowMysql]
        );

        const autoDispatched = [];
        for (const veh of expiredVehicles) {
            const result = await freeAndReassignVehicle(veh.warehouse_id, veh.vehicle_id, veh.current_order_id);
            if (result.assignedNewOrder && result.newOrderDetails) {
                autoDispatched.push(result.newOrderDetails);
            }
        }

        const [allVehicles] = await pool.query('SELECT * FROM vehicles');
        const [pendingList] = await pool.query('SELECT * FROM pending_orders WHERE status = "PENDING"');

        res.json({
            success: true,
            expired_count: expiredVehicles.length,
            auto_dispatched: autoDispatched,
            fleet_statuses: allVehicles,
            pending_orders: pendingList
        });
    } catch (err) {
        console.error('Check Timers Error:', err);
        res.status(500).json({ error: 'Failed to update expired vehicle timers.' });
    }
};