'use client';

import React, { useState, useEffect } from 'react';

export default function WarehousesPage() {
  const [result, setResult] = useState(null);
  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [loading, setLoading] = useState(false);

  // Pending-orders popups: click a warehouse's "⏳ X pending" badge to see
  // the list, then click an order in that list to see its full details.
  const [pendingModalWarehouse, setPendingModalWarehouse] = useState(null);
  const [pendingOrderDetail, setPendingOrderDetail] = useState(null);

  // Custom Delivery Charges — synced with the backend
  // (delivery_rate_settings table). Only bike/van per-km rate now —
  // handling fees were removed.
  const [bikeRate, setBikeRate] = useState(8);
  const [vanRate, setVanRate] = useState(15);
  const [ratesLoading, setRatesLoading] = useState(false);

  // Search-by-order-id to mark delivered & free the rider immediately
  const [searchOrderId, setSearchOrderId] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchMessage, setSearchMessage] = useState(null);
  const [searchError, setSearchError] = useState(null);

  const warehouses = [
    { id: 'WH-THALTEJ', name: 'Thaltej Warehouse', lat: 23.0497, lng: 72.5176 },
    { id: 'WH-NARODA', name: 'Naroda Warehouse', lat: 23.0691, lng: 72.6713 },
    { id: 'WH-GOTA', name: 'Gota Warehouse', lat: 23.1028, lng: 72.5325 },
    { id: 'WH-VAISHNODEVI', name: 'Vaishnodevi Warehouse', lat: 23.1294, lng: 72.5447 },
    { id: 'WH-VASTRAL', name: 'Vastral Warehouse', lat: 23.0039, lng: 72.6631 }
  ];

  useEffect(() => {
    const saved = localStorage.getItem('fulfillment_result');
    if (saved) {
      try { setResult(JSON.parse(saved)); } catch (e) { localStorage.removeItem('fulfillment_result'); }
    }
    loadRatesFromBackend();
  }, []);

  const loadRatesFromBackend = async () => {
    try {
      setRatesLoading(true);
      const res = await fetch('http://localhost:5000/api/settings/rates');
      const data = await res.json();
      if (data.success && data.rates) {
        setBikeRate(parseFloat(data.rates.bike_rate_per_km));
        setVanRate(parseFloat(data.rates.van_rate_per_km));
      }
    } catch (err) {
      // Backend unreachable — fall back to whatever was last saved locally.
      const savedBikeRate = localStorage.getItem('custom_bike_rate');
      const savedVanRate = localStorage.getItem('custom_van_rate');
      if (savedBikeRate) setBikeRate(parseFloat(savedBikeRate));
      if (savedVanRate) setVanRate(parseFloat(savedVanRate));
    } finally {
      setRatesLoading(false);
    }
  };

  const handleSaveRates = async (e) => {
    e.preventDefault();
    try {
      setRatesLoading(true);
      const res = await fetch('http://localhost:5000/api/settings/rates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bike_rate_per_km: bikeRate,
          van_rate_per_km: vanRate
        })
      });
      const data = await res.json();
      if (data.success) {
        // Keep a local cache too, purely as an offline fallback.
        localStorage.setItem('custom_bike_rate', bikeRate.toString());
        localStorage.setItem('custom_van_rate', vanRate.toString());
        alert('Custom delivery rates updated successfully! New orders will now use these rates.');
      } else {
        alert(data.error || 'Failed to update rates.');
      }
    } catch (err) {
      alert('Could not reach backend to save rates. Check your API server.');
    } finally {
      setRatesLoading(false);
    }
  };

  // Merges fresh fleet/pending data in, and — when a vehicle was just freed
  // and reassigned to a pending order — swaps that order's card from
  // PENDING-QUEUE to its real vehicle/timer details so it shows correctly
  // wherever fulfillments are rendered (e.g. back on the main Dashboard).
  const applyFleetUpdate = (data) => {
    let updatedFulfillments = result?.defined_warehouse_fulfillments || [];

    if (data.new_order_details) {
      const d = data.new_order_details;
      const idx = updatedFulfillments.findIndex((f) => f.order_id === d.order_id);
      if (idx >= 0) {
        updatedFulfillments = [...updatedFulfillments];
        updatedFulfillments[idx] = d;
      } else {
        updatedFulfillments = [...updatedFulfillments, d];
      }
    }

    const updated = {
      ...result,
      defined_warehouse_fulfillments: updatedFulfillments,
      fleet_statuses: data.fleet_statuses,
      pending_orders: data.pending_orders
    };
    setResult(updated);
    localStorage.setItem('fulfillment_result', JSON.stringify(updated));
  };

  const handleFreeVehicle = async (warehouse_id, vehicle_id) => {
    try {
      setLoading(true);
      const res = await fetch('http://localhost:5000/api/orders/vehicle/free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ warehouse_id, vehicle_id })
      });
      const data = await res.json();
      if (data.success) {
        applyFleetUpdate(data);
        setSelectedVehicle(null);
      } else {
        alert(data.error || 'Failed to update vehicle status.');
      }
    } catch (err) {
      alert('Failed to update vehicle status.');
    } finally {
      setLoading(false);
    }
  };

  // Search by order_id → mark that order Delivered → free its rider →
  // auto-dispatch the next matching-priority pending order if any is waiting.
  const handleFreeByOrderId = async (e) => {
    e.preventDefault();
    if (!searchOrderId.trim()) return;
    try {
      setSearchLoading(true);
      setSearchMessage(null);
      setSearchError(null);
      const res = await fetch('http://localhost:5000/api/orders/vehicle/free-by-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: searchOrderId.trim() })
      });
      const data = await res.json();
      if (data.success) {
        applyFleetUpdate(data);
        setSearchMessage(data.message);
        setSearchOrderId('');
      } else {
        setSearchError(data.error || 'Order not found or not currently in progress.');
      }
    } catch (err) {
      setSearchError('Could not reach backend to look up this order.');
    } finally {
      setSearchLoading(false);
    }
  };

  const fleetList = result?.fleet_statuses || [];
  const pendingList = result?.pending_orders || [];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <h2 className="text-xl font-black text-slate-900 mb-1">🏭 Ahmedabad 5 Warehouses & Live Fleet Lifecycle</h2>
          <p className="text-xs text-slate-500">Each warehouse operates 3 Express Bikes + 2 Vans. Click any vehicle to inspect details or manually free the rider upon return. Click "pending" on a hub to see orders waiting there.</p>
        </div>

        {/* Custom Delivery Charges Configuration Form — bike/van rate only, saved to backend */}
        <form onSubmit={handleSaveRates} className="bg-slate-50 border border-slate-200 p-4 rounded-xl flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase">Bike Rate (₹/km)</label>
            <input
              type="number"
              step="0.1"
              value={bikeRate}
              onChange={(e) => setBikeRate(parseFloat(e.target.value) || 0)}
              className="w-24 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 mt-1"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase">Van Rate (₹/km)</label>
            <input
              type="number"
              step="0.1"
              value={vanRate}
              onChange={(e) => setVanRate(parseFloat(e.target.value) || 0)}
              className="w-24 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 mt-1"
            />
          </div>
          <button
            type="submit"
            disabled={ratesLoading}
            className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition shadow-xs"
          >
            {ratesLoading ? 'Saving...' : 'Save Rates'}
          </button>
        </form>
      </div>

      {/* Search Order ID → Mark Delivered & Free Rider Immediately */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
        <h3 className="text-sm font-extrabold text-slate-900 mb-1">🔎 Free a Rider by Order ID</h3>
        <p className="text-xs text-slate-500 mb-4">Search any in-progress order to mark it Delivered and instantly free the rider. If a matching-priority order is waiting in that hub's pending queue, it will auto-dispatch to the freed rider.</p>
        <form onSubmit={handleFreeByOrderId} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={searchOrderId}
            onChange={(e) => setSearchOrderId(e.target.value)}
            placeholder="e.g. ORD-AHM-901"
            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-800 focus:outline-none focus:border-emerald-500 shadow-xs"
          />
          <button
            type="submit"
            disabled={searchLoading}
            className="bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-xl text-xs transition shadow-xs whitespace-nowrap"
          >
            {searchLoading ? 'Searching...' : '✅ Mark Delivered & Free Rider'}
          </button>
        </form>
        {searchMessage && (
          <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 mt-3">{searchMessage}</p>
        )}
        {searchError && (
          <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-2 mt-3">{searchError}</p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {warehouses.map((wh) => {
          const hubVehicles = fleetList.filter((v) => v.warehouse_id === wh.id);
          const hubPendingCount = pendingList.filter((p) => p.warehouse_id === wh.id).length;
          return (
            <div key={wh.id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center mb-3 border-b border-slate-100 pb-3">
                  <span className="font-extrabold text-slate-900 text-sm">{wh.name}</span>
                  <span className="text-[10px] bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md font-mono font-bold">{wh.id}</span>
                </div>
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[11px] text-slate-500">📍 Lat: {wh.lat}, Lng: {wh.lng}</p>
                  {hubPendingCount > 0 && (
                    <button
                      onClick={() => setPendingModalWarehouse(wh)}
                      className="text-[10px] bg-amber-100 text-amber-800 font-black px-2 py-0.5 rounded-md hover:bg-amber-200 transition cursor-pointer"
                    >
                      ⏳ {hubPendingCount} pending
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {hubVehicles.length === 0 ? (
                    <p className="text-xs text-slate-400 italic py-4 text-center">Fleet initializing... Process an order to view live status.</p>
                  ) : (
                    hubVehicles.map((veh, idx) => (
                      <div
                        key={idx}
                        onClick={() => setSelectedVehicle({ ...veh, warehouse_name: wh.name })}
                        className="flex justify-between items-center text-xs bg-slate-50 hover:bg-emerald-50/50 p-2.5 rounded-xl border border-slate-200 cursor-pointer transition"
                      >
                        <div className="flex flex-col">
                          <span className="font-bold text-slate-700">🚚 {veh.vehicle_id} ({veh.vehicle_type})</span>
                          {veh.status === 'BUSY' && veh.current_order_id && (
                            <span className="text-[10px] text-slate-400 font-mono mt-0.5">Order: {veh.current_order_id}</span>
                          )}
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${veh.status === 'BUSY' ? 'bg-red-100 text-red-700 animate-pulse' : 'bg-emerald-100 text-emerald-700'}`}>
                          {veh.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Vehicle Details Modal */}
      {selectedVehicle && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full shadow-2xl">
            <h3 className="text-base font-black text-slate-900 mb-2">🚚 Vehicle Details & Lifecycle</h3>
            <div className="space-y-2 text-xs text-slate-600 mb-6 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <p><strong>Warehouse:</strong> {selectedVehicle.warehouse_name} ({selectedVehicle.warehouse_id})</p>
              <p><strong>Vehicle ID:</strong> {selectedVehicle.vehicle_id}</p>
              <p><strong>Type:</strong> {selectedVehicle.vehicle_type}</p>
              <p><strong>Current Status:</strong> <span className={selectedVehicle.status === 'BUSY' ? 'text-red-600 font-bold' : 'text-emerald-600 font-bold'}>{selectedVehicle.status}</span></p>
              {selectedVehicle.status === 'BUSY' && selectedVehicle.current_order_id && (
                <p><strong>Busy With Order:</strong> <span className="font-mono">{selectedVehicle.current_order_id}</span></p>
              )}
              {selectedVehicle.next_free_time && (
                <p><strong>Expected Free Time:</strong> {new Date(selectedVehicle.next_free_time).toLocaleString()}</p>
              )}
            </div>

            <div className="flex gap-3">
              {selectedVehicle.status === 'BUSY' && (
                <button
                  onClick={() => handleFreeVehicle(selectedVehicle.warehouse_id, selectedVehicle.vehicle_id)}
                  disabled={loading}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs transition shadow-sm"
                >
                  {loading ? 'Updating...' : '✅ Mark Delivered & Free Rider'}
                </button>
              )}
              <button
                onClick={() => setSelectedVehicle(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pending Orders List Modal (per warehouse) */}
      {pendingModalWarehouse && !pendingOrderDetail && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-lg w-full shadow-2xl max-h-[80vh] overflow-y-auto">
            <h3 className="text-base font-black text-slate-900 mb-1">⏳ Pending Orders — {pendingModalWarehouse.name}</h3>
            <p className="text-xs text-slate-500 mb-4">Waiting for a matching-priority rider to free up at this hub. Click an order to see full details.</p>
            <div className="space-y-2">
              {pendingList
                .filter((p) => p.warehouse_id === pendingModalWarehouse.id)
                .map((p, i) => (
                  <div
                    key={i}
                    onClick={() => setPendingOrderDetail(p)}
                    className="flex justify-between items-center text-xs bg-slate-50 hover:bg-amber-50 p-3 rounded-xl border border-slate-200 cursor-pointer transition"
                  >
                    <div className="flex flex-col">
                      <span className="font-bold text-slate-800">{p.order_id}</span>
                      <span className="text-[10px] text-slate-400">{p.customer_name}</span>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${p.order_priority === 'HIGH' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>
                      {p.order_priority}
                    </span>
                  </div>
                ))}
              {pendingList.filter((p) => p.warehouse_id === pendingModalWarehouse.id).length === 0 && (
                <p className="text-xs text-slate-400 italic text-center py-6">No pending orders here right now — they may have just been dispatched.</p>
              )}
            </div>
            <button
              onClick={() => setPendingModalWarehouse(null)}
              className="w-full mt-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Pending Order Detail Modal */}
      {pendingOrderDetail && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full shadow-2xl">
            <h3 className="text-base font-black text-slate-900 mb-2">📦 {pendingOrderDetail.order_id}</h3>
            <div className="space-y-2 text-xs text-slate-600 mb-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <p><strong>Customer:</strong> {pendingOrderDetail.customer_name}</p>
              <p>
                <strong>Priority:</strong>{' '}
                <span className={pendingOrderDetail.order_priority === 'HIGH' ? 'text-red-600 font-bold' : 'text-blue-600 font-bold'}>
                  {pendingOrderDetail.order_priority}
                </span>
              </p>
              <p><strong>Destination:</strong> {pendingOrderDetail.delivery_address}</p>
              {pendingOrderDetail.created_at && (
                <p><strong>Waiting Since:</strong> {new Date(pendingOrderDetail.created_at).toLocaleString()}</p>
              )}
              <div>
                <strong>Items:</strong>
                <div className="mt-1 space-y-1">
                  {JSON.parse(pendingOrderDetail.items_json || '[]').map((item, i) => (
                    <div key={i} className="flex justify-between bg-white px-2 py-1 rounded-lg border border-slate-200">
                      <span>{item.sku}</span>
                      <span className="font-bold">Qty: {item.quantity || 1}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-4">
              This order auto-dispatches the moment a matching {pendingOrderDetail.order_priority === 'HIGH' ? 'Express Bike' : 'Van'} frees up at this hub.
            </p>
            <button
              onClick={() => setPendingOrderDetail(null)}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-xl text-xs transition"
            >
              ← Back to List
            </button>
          </div>
        </div>
      )}
    </div>
  );
}