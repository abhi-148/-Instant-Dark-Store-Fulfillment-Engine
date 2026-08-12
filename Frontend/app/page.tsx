'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import LiveTrackingModal from '../app/components/LiveTrackingModal';

const PAGE_SIZE = 10;

type StatusFilter = 'ALL' | 'PENDING' | 'ON_THE_WAY' | 'DELIVERED';

export default function DashboardPage() {
  const [result, setResult] = useState<any>(null);
  const [currentTime, setCurrentTime] = useState<number>(Date.now());

  // NEW: status filter dropdown + pagination state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // NEW: which order's live tracking modal is open (null = closed)
  const [trackingOrder, setTrackingOrder] = useState<any>(null);

  // Loads whatever was last processed (from /upload flow) out of localStorage.
  useEffect(() => {
    const loadData = () => {
      const saved = localStorage.getItem('fulfillment_result');
      if (saved) {
        try {
          setResult(JSON.parse(saved));
        } catch (e) {
          localStorage.removeItem('fulfillment_result');
        }
      }
    };

    loadData();

    // Ticks every second so countdown labels re-render live.
    const tickInterval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => clearInterval(tickInterval);
  }, []);

  // Syncs with backend's existing /api/orders/check-timers endpoint.
  // This actually flips expired BUSY vehicles to FREE and auto-dispatches
  // any matching pending order server-side — the dashboard just needs to
  // pull the latest fleet_statuses / pending_orders after that happens.
  useEffect(() => {
    const syncTimers = async () => {
      try {
        const res = await fetch('http://localhost:5000/api/orders/check-timers');
        const data = await res.json();
        if (data.success) {
          setResult((prev: any) => {
            if (!prev) return prev;

            let updatedFulfillments = prev.defined_warehouse_fulfillments || [];

            // Orders that just auto-dispatched from the pending queue (their
            // vehicle's timer expired, freeing it up for the next matching
            // priority order) need their card swapped from PENDING-QUEUE to
            // the real vehicle/timer info — this is what makes those orders
            // actually show up correctly on the dashboard once a rider frees.
            if (data.auto_dispatched && data.auto_dispatched.length > 0) {
              const dispatchedMap = new Map(data.auto_dispatched.map((d: any) => [d.order_id, d]));
              updatedFulfillments = updatedFulfillments.map((f: any) =>
                dispatchedMap.has(f.order_id) ? dispatchedMap.get(f.order_id) : f
              );
              data.auto_dispatched.forEach((d: any) => {
                if (!updatedFulfillments.some((f: any) => f.order_id === d.order_id)) {
                  updatedFulfillments = [...updatedFulfillments, d];
                }
              });
            }

            const updated = {
              ...prev,
              defined_warehouse_fulfillments: updatedFulfillments,
              fleet_statuses: data.fleet_statuses,
              pending_orders: data.pending_orders
            };
            localStorage.setItem('fulfillment_result', JSON.stringify(updated));
            return updated;
          });
        }
      } catch (e) {
        console.error('Timer sync failed:', e);
      }
    };

    syncTimers();
    const syncInterval = setInterval(syncTimers, 5000); // every 5s is enough, no need to hammer the API every second
    return () => clearInterval(syncInterval);
  }, []);

  const fulfillments = result?.defined_warehouse_fulfillments || [];
  const pendingOrders = result?.pending_orders || [];

  // Live-computed from the actual fulfillments list currently on screen —
  // instead of trusting the static summary_metrics snapshot returned by the
  // very first /process call (which never updates when more orders get
  // uploaded/merged in, causing the top box to fall out of sync with the
  // cards below it, e.g. showing "2 Processed" while 4+ order cards render).
  const metrics = useMemo(() => {
    let highCount = 0;
    let standardCount = 0;
    let totalDistance = 0;
    let totalCost = 0;
    let totalOrderValue = 0;

    fulfillments.forEach((f: any) => {
      if (f.order_priority === 'HIGH') highCount++;
      else standardCount++;
      totalDistance += f.vehicle_lifecycle?.round_trip_distance_km || 0;
      totalCost += f.vehicle_lifecycle?.roundtrip_cost_inr || 0;
      totalOrderValue += f.order_total_inr || 0;
    });

    return {
      total_orders_processed: fulfillments.length,
      high_priority_fulfilled: highCount,
      standard_priority_fulfilled: standardCount,
      total_roundtrip_distance_km: parseFloat(totalDistance.toFixed(2)),
      total_fulfillment_cost_inr: parseFloat(totalCost.toFixed(2)),
      total_order_value_inr: parseFloat(totalOrderValue.toFixed(2))
    };
  }, [fulfillments]);

  // Formats a next_free_time ISO string into "Xm Ys" left, or a fallback label.
  const getTimeLeftLabel = (nextFreeTimeIso: string | null | undefined) => {
    if (!nextFreeTimeIso) return null;
    const diffMs = new Date(nextFreeTimeIso).getTime() - currentTime;
    if (diffMs <= 0) return 'Arriving any moment';
    const totalSec = Math.floor(diffMs / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}m ${secs.toString().padStart(2, '0')}s left`;
  };

  // NEW: single source of truth for an order's live display status, reused
  // by both the badge rendering AND the filter dropdown so they can never
  // disagree with each other.
  const getOrderStatus = (fulfillment: any): StatusFilter => {
    const isPending = fulfillment.vehicle_assigned === 'PENDING-QUEUE';
    if (isPending) return 'PENDING';

    const matchedVehicle = result?.fleet_statuses?.find(
      (v: any) => v.vehicle_id === fulfillment.vehicle_assigned && v.warehouse_id === fulfillment.defined_warehouse.warehouse_id
    );
    const isSameOrderOnVehicle = matchedVehicle?.current_order_id === fulfillment.order_id;
    const isVehicleBusy = matchedVehicle?.status === 'BUSY' && isSameOrderOnVehicle;

    return isVehicleBusy ? 'ON_THE_WAY' : 'DELIVERED';
  };

  // NEW: apply the dropdown filter before paginating.
  const filteredFulfillments = useMemo(() => {
    if (statusFilter === 'ALL') return fulfillments;
    return fulfillments.filter((f: any) => getOrderStatus(f) === statusFilter);
  }, [fulfillments, statusFilter, result?.fleet_statuses]);

  // NEW: reset to page 1 whenever the filter (or underlying data) changes
  // the size of the filtered list enough that the current page no longer exists.
  const totalPages = Math.max(1, Math.ceil(filteredFulfillments.length / PAGE_SIZE));
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(1);
  }, [totalPages, currentPage]);

  const paginatedFulfillments = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredFulfillments.slice(start, start + PAGE_SIZE);
  }, [filteredFulfillments, currentPage]);

  const handleFilterChange = (value: StatusFilter) => {
    setStatusFilter(value);
    setCurrentPage(1);
  };

  const statusLabels: Record<StatusFilter, string> = {
    ALL: 'All Orders',
    PENDING: '⏳ Pending',
    ON_THE_WAY: '🚀 On The Way',
    DELIVERED: '✅ Delivered'
  };

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-emerald-600 to-teal-700 rounded-2xl p-8 text-white shadow-lg flex flex-col md:flex-row justify-between items-center gap-6">
        <div>
          <span className="bg-emerald-800 text-emerald-200 text-xs px-3 py-1 rounded-full font-bold uppercase tracking-wider">Live Operations Hub</span>
          <h2 className="text-3xl font-black mt-2">Ahmedabad Fast Fulfillment Engine</h2>
          <p className="text-emerald-100 text-sm mt-1">Instant dark store multi-warehouse allocation, live fleet cycles, and priority routing.</p>
        </div>
        <Link
          href="/upload"
          className="bg-white text-emerald-800 hover:bg-emerald-50 px-6 py-3 rounded-xl font-extrabold text-sm shadow-md transition whitespace-nowrap"
        >
          🚀 Upload Judge JSON
        </Link>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Processed Orders</p>
          <p className="text-3xl font-black text-slate-900 mt-2">{metrics.total_orders_processed}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">High Priority (Bikes)</p>
          <p className="text-3xl font-black text-emerald-600 mt-2">{metrics.high_priority_fulfilled}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Roundtrip Distance</p>
          <p className="text-3xl font-black text-amber-600 mt-2">{metrics.total_roundtrip_distance_km} <span className="text-sm font-normal text-slate-500">km</span></p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Delivery Charges</p>
          <p className="text-3xl font-black text-indigo-600 mt-2">₹{metrics.total_fulfillment_cost_inr}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Order Value</p>
          <p className="text-3xl font-black text-teal-600 mt-2">₹{metrics.total_order_value_inr ?? 0}</p>
          <p className="text-[10px] text-slate-400 mt-1">Products + Delivery Charges</p>
        </div>
      </div>

      {/* Pending Orders Alert Banner if any */}
      {pendingOrders.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <span className="text-amber-600 text-xl font-bold">⚠️</span>
            <div>
              <p className="text-xs font-black text-amber-900">Fleet Fully Occupied! {pendingOrders.length} order(s) waiting in Pending Queue.</p>
              <p className="text-[11px] text-amber-700">Orders will auto-assign as soon as a matching-priority vehicle is freed at that warehouse.</p>
            </div>
          </div>
          <Link href="/warehouses" className="bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs px-4 py-2 rounded-xl transition shadow-xs">
            Manage Fleet &rarr;
          </Link>
        </div>
      )}

      {/* Active Fulfillments Feed */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-6">
          <h3 className="text-base font-extrabold text-slate-900">⚡ Active Order Allocations & Live Timers</h3>

          {/* NEW: status filter dropdown */}
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-slate-500 uppercase">Filter:</label>
            <select
              value={statusFilter}
              onChange={(e) => handleFilterChange(e.target.value as StatusFilter)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-500 shadow-xs cursor-pointer"
            >
              <option value="ALL">All Orders</option>
              <option value="PENDING">⏳ Pending</option>
              <option value="ON_THE_WAY">🚀 On The Way</option>
              <option value="DELIVERED">✅ Delivered</option>
            </select>
          </div>
        </div>

        {fulfillments.length === 0 ? (
          <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <p className="text-sm font-medium">No active orders processed yet.</p>
            <Link href="/upload" className="text-emerald-600 font-bold text-xs mt-2 inline-block hover:underline">Upload judge orders to start &rarr;</Link>
          </div>
        ) : filteredFulfillments.length === 0 ? (
          <div className="text-center py-12 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <p className="text-sm font-medium">No orders match "{statusLabels[statusFilter]}" right now.</p>
          </div>
        ) : (
          <>
            <div className="space-y-4 max-h-[600px] overflow-y-auto pr-2">
              {paginatedFulfillments.map((fulfillment: any, idx: number) => {
                const status = getOrderStatus(fulfillment);
                const isPending = status === 'PENDING';
                const isVehicleBusy = status === 'ON_THE_WAY';

                const matchedVehicle = result?.fleet_statuses?.find(
                  (v: any) => v.vehicle_id === fulfillment.vehicle_assigned && v.warehouse_id === fulfillment.defined_warehouse.warehouse_id
                );

                const nextFreeTimeSource = fulfillment.vehicle_lifecycle?.vehicle_next_free_time || matchedVehicle?.next_free_time;
                const timeLeftLabel = isVehicleBusy ? getTimeLeftLabel(nextFreeTimeSource) : null;

                return (
                  <div key={fulfillment.order_id || idx} className="bg-slate-50 border border-slate-200 rounded-2xl p-5 flex flex-col gap-4 shadow-xs">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-200 pb-3">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="font-black text-slate-900 text-base">{fulfillment.order_id}</span>
                        <span className={`px-2.5 py-0.5 rounded text-[10px] font-black uppercase ${fulfillment.order_priority === 'HIGH' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>
                          {fulfillment.order_priority}
                        </span>
                        <span className="text-xs font-bold text-slate-700">👤 {fulfillment.customer_name || 'Customer'}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* NEW: Track Live button — disabled while still pending, no rider assigned yet */}
                        {!isPending && (
                          <button
                            onClick={() => setTrackingOrder(fulfillment)}
                            className="px-3 py-1 rounded-full text-xs font-black bg-slate-900 text-white hover:bg-slate-700 transition shadow-xs"
                          >
                            🗺️ Track Live
                          </button>
                        )}
                      <span className={`px-3 py-1 rounded-full text-xs font-black tracking-wider shadow-xs ${
  isPending ? 'bg-amber-100 text-amber-800 border border-amber-300' : isVehicleBusy ? 'bg-teal-100 text-teal-800' : 'bg-emerald-100 text-emerald-800'
}`}>
                          {isPending ? '⏳ PENDING (NO VEHICLE FREE)' : isVehicleBusy ? '🚀 ON THE WAY' : '✅ DELIVERED'}
                        </span>
                        {timeLeftLabel && (
                          <span className="px-3 py-1 rounded-full text-xs font-black tracking-wider bg-slate-900 text-white shadow-xs">
                            ⏱ {timeLeftLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div>
                        <p className="text-slate-500 font-bold mb-1">📍 Delivery Destination:</p>
                        <p className="text-slate-800 font-medium">{fulfillment.customer_address}</p>
                      </div>
                      <div>
                        <p className="text-slate-500 font-bold mb-1">📦 Ordered Products (SKUs & Price):</p>
                        <div className="space-y-1">
                          {fulfillment.items_fulfilled.map((item: any, i: number) => (
                            <div key={i} className="flex justify-between bg-white px-3 py-1.5 rounded-xl border border-slate-200">
                              <span className="font-semibold text-slate-700">{item.sku} (Qty: {item.qty})</span>
                              <span className="font-black text-emerald-600">₹{(item.unit_price_inr * item.qty).toFixed(2)} <span className="text-[10px] text-slate-400 font-normal">(₹{item.unit_price_inr}/unit)</span></span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap justify-between items-center bg-white px-4 py-3 rounded-xl border border-slate-200 text-xs gap-4">
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold">Warehouse Hub (Nearest)</p>
                        <p className="font-bold text-slate-800">{fulfillment.defined_warehouse.warehouse_name}</p>
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold">Assigned Vehicle</p>
                        <p className={`font-bold ${isPending ? 'text-amber-600' : 'text-emerald-600'}`}>{fulfillment.vehicle_assigned}</p>
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold">Total Trip Distance</p>
                        <p className="font-bold text-slate-800">{fulfillment.vehicle_lifecycle.round_trip_distance_km} km</p>
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold">Delivery / Trip Charges</p>
                        <p className="font-black text-indigo-600">₹{fulfillment.vehicle_lifecycle.roundtrip_cost_inr}</p>
                      </div>
                      {timeLeftLabel && (
                        <div>
                          <p className="text-slate-400 text-[10px] uppercase font-bold">Time Left</p>
                          <p className="font-black text-teal-600">{timeLeftLabel}</p>
                        </div>
                      )}
                    </div>

                    {/* Order total price = product value + delivery charge */}
                    <div className="flex justify-between items-center bg-teal-50 border border-teal-200 px-4 py-3 rounded-xl text-xs">
                      <div>
                        <p className="text-teal-700 text-[10px] uppercase font-bold">Products Value</p>
                        <p className="font-bold text-slate-800">₹{fulfillment.items_total_inr ?? '—'}</p>
                      </div>
                      <span className="text-teal-400 font-black text-base">+</span>
                      <div>
                        <p className="text-teal-700 text-[10px] uppercase font-bold">Delivery Charge</p>
                        <p className="font-bold text-slate-800">₹{fulfillment.vehicle_lifecycle.roundtrip_cost_inr}</p>
                      </div>
                      <span className="text-teal-400 font-black text-base">=</span>
                      <div>
                        <p className="text-teal-700 text-[10px] uppercase font-bold">Order Total</p>
                        <p className="font-black text-teal-700 text-base">₹{fulfillment.order_total_inr ?? '—'}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* NEW: pagination controls — 10 orders per page */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-5 pt-4 border-t border-slate-200">
                <p className="text-[11px] font-semibold text-slate-500">
                  Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filteredFulfillments.length)} of {filteredFulfillments.length} orders
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  >
                    ← Prev
                  </button>
                  <span className="text-xs font-black text-slate-700 px-2">
                    Page {currentPage} of {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* NEW: Live tracking modal */}
      {trackingOrder && (
        <LiveTrackingModal fulfillment={trackingOrder} onClose={() => setTrackingOrder(null)} />
      )}
    </div>
  );
}