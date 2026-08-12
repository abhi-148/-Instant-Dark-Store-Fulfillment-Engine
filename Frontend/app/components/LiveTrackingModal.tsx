// @ts-nocheck
'use client';

import React, { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    L: any;
  }
}

interface LiveTrackingModalProps {
  fulfillment: any;
  onClose: () => void;
}

function loadLeaflet(): Promise<any> {
  return new Promise((resolve, reject) => {
    if (window.L) {
      resolve(window.L);
      return;
    }
    if (!document.querySelector('link[data-leaflet]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      link.setAttribute('data-leaflet', 'true');
      document.head.appendChild(link);
    }

    const existingScript = document.querySelector('script[data-leaflet]');
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(window.L));
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.setAttribute('data-leaflet', 'true');
    script.async = true;
    script.onload = () => resolve(window.L);
    script.onerror = reject;
    document.body.appendChild(script);
  });
}

type Phase = 'not_started' | 'outbound' | 'at_customer' | 'returning' | 'completed';

const RIDER_NAMES = ['Shekhar', 'Ravi', 'Kiran', 'Amit', 'Vikram', 'Suresh', 'Manoj', 'Deepak', 'Rahul', 'Sanjay'];
function riderNameFor(vehicleId: string) {
  if (!vehicleId) return 'Rider';
  let hash = 0;
  for (let i = 0; i < vehicleId.length; i++) hash = (hash * 31 + vehicleId.charCodeAt(i)) >>> 0;
  return RIDER_NAMES[hash % RIDER_NAMES.length];
}

// Generates a slightly curved route polyline between warehouse and customer for realistic street routing
function generateRoutePoints(lat1: number, lng1: number, lat2: number, lng2: number) {
  const points = [];
  const steps = 30;
  // Add a slight geographic curve offset to simulate real city turns
  const midLat = (lat1 + lat2) / 2 + (lng2 - lng1) * 0.15;
  const midLng = (lng1 + lng2) / 2 - (lat2 - lat1) * 0.15;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Quadratic bezier curve formula
    const lat = (1 - t) * (1 - t) * lat1 + 2 * (1 - t) * t * midLat + t * t * lat2;
    const lng = (1 - t) * (1 - t) * lng1 + 2 * (1 - t) * t * midLng + t * t * lng2;
    points.push([lat, lng]);
  }
  return points;
}

export default function LiveTrackingModal({ fulfillment, onClose }: LiveTrackingModalProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const vehicleMarkerRef = useRef<any>(null);
  const traveledLineRef = useRef<any>(null);
  const remainingLineRef = useRef<any>(null);

  const [currentTime, setCurrentTime] = useState(Date.now());
  const [phase, setPhase] = useState<Phase>('not_started');
  const [msToArrival, setMsToArrival] = useState(0);

  const warehouse = fulfillment.defined_warehouse;
  const wLat = warehouse?.warehouse_lat || 23.0225;
  const wLng = warehouse?.warehouse_lng || 72.5714;
  const cLat = fulfillment.customer_lat || (wLat + 0.02);
  const cLng = fulfillment.customer_lng || (wLng + 0.02);
  
  const isBike = fulfillment.order_priority === 'HIGH';
  const vehicleEmoji = isBike ? '🏍️' : '🚚';
  const riderName = riderNameFor(fulfillment.vehicle_assigned);
  const oneWayKm = fulfillment.vehicle_lifecycle?.one_way_distance_km || 3.5;

  const routePoints = useRef(generateRoutePoints(wLat, wLng, cLat, cLng)).current;

  // Tick every second
  useEffect(() => {
    const t = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const computeProgress = () => {
    const lifecycle = fulfillment.vehicle_lifecycle;
    if (!lifecycle?.vehicle_next_free_time) {
      return { lat: wLat, lng: wLng, phase: 'outbound', msToArrival: 600000, ratio: 0 };
    }

    const totalBusyMs = (lifecycle.total_busy_time_mins || 15) * 60000;
    const outboundMs = (lifecycle.outbound_delivery_mins || 10) * 60000;
    const nextFreeMs = new Date(lifecycle.vehicle_next_free_time).getTime();
    const startMs = nextFreeMs - totalBusyMs;
    const elapsedMs = currentTime - startMs;

    if (elapsedMs <= 0) {
      return { lat: wLat, lng: wLng, phase: 'not_started', msToArrival: outboundMs, ratio: 0 };
    }
    if (elapsedMs <= outboundMs) {
      const ratio = outboundMs > 0 ? Math.min(1, elapsedMs / outboundMs) : 1;
      const idx = Math.floor(ratio * (routePoints.length - 1));
      const pt = routePoints[idx] || routePoints[0];
      return {
        lat: pt[0],
        lng: pt[1],
        phase: 'outbound',
        msToArrival: outboundMs - elapsedMs,
        ratio
      };
    }
    return { lat: cLat, lng: cLng, phase: 'completed', msToArrival: 0, ratio: 1 };
  };

  // Initialize Map
  useEffect(() => {
    let cancelled = false;

    loadLeaflet().then((L) => {
      if (cancelled || !mapContainerRef.current || mapRef.current) return;

      const bounds = L.latLngBounds([[wLat, wLng], [cLat, cLng]]);
      const map = L.map(mapContainerRef.current, { zoomControl: false }).fitBounds(bounds, { padding: [50, 50] });
      
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap'
      }).addTo(map);

      // Warehouse Marker
      const whIcon = L.divIcon({
        html: '<div style="background:#0f766e;width:14px;height:14px;border-radius:50%;border:3px solid white;box-shadow:0 0 0 2px #0f766e;"></div>',
        className: '',
        iconSize: [20, 20]
      });
      L.marker([wLat, wLng], { icon: whIcon }).addTo(map).bindPopup('<b>Warehouse Hub</b>');

      // Customer Marker
      const custIcon = L.divIcon({
        html: '<div style="font-size:24px;">📍</div>',
        className: '',
        iconSize: [26, 26],
        iconAnchor: [13, 26]
      });
      L.marker([cLat, cLng], { icon: custIcon }).addTo(map).bindPopup('<b>Customer Destination</b>');

      // Initial split lines (Traveled path = grey/faded, Remaining path = bright green/blue)
      const initialSplit = Math.floor(routePoints.length * 0.1);
      const traveled = routePoints.slice(0, initialSplit + 1);
      const remaining = routePoints.slice(initialSplit);

      traveledLineRef.current = L.polyline(traveled, { color: '#94a3b8', weight: 4, opacity: 0.7 }).addTo(map);
      remainingLineRef.current = L.polyline(remaining, { color: '#10b981', weight: 5 }).addTo(map);

      // Vehicle Marker
      const vehicleIcon = L.divIcon({
        html: `<div style="font-size:28px; filter: drop-shadow(0 3px 3px rgba(0,0,0,0.3));">${vehicleEmoji}</div>`,
        className: '',
        iconSize: [32, 32],
        iconAnchor: [16, 16]
      });
      const marker = L.marker([wLat, wLng], { icon: vehicleIcon }).addTo(map);
      vehicleMarkerRef.current = marker;

      mapRef.current = map;
    });

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Update Rider position & shrink route line dynamically per tick
  useEffect(() => {
    const progress = computeProgress();
    setPhase(progress.phase);
    setMsToArrival(progress.msToArrival);

    if (vehicleMarkerRef.current && progress.lat != null) {
      vehicleMarkerRef.current.setLatLng([progress.lat, progress.lng]);
    }

    if (window.L && routePoints.length > 0) {
      const splitIdx = Math.floor(progress.ratio * (routePoints.length - 1));
      const traveled = routePoints.slice(0, splitIdx + 1);
      const remaining = routePoints.slice(splitIdx);

      if (traveledLineRef.current) traveledLineRef.current.setLatLngs(traveled);
      if (remainingLineRef.current) remainingLineRef.current.setLatLngs(remaining);
    }
  }, [currentTime]);

  const isDelivered = phase === 'completed' || msToArrival <= 0;
  const arrivingMins = Math.max(0, Math.ceil(msToArrival / 60000));

  const headerTitle = isDelivered ? 'Order Delivered Successfully' : 'Order is on the way';
  const headerSubtitle = isDelivered ? '✓ Completed' : `Arriving in ${arrivingMins} min${arrivingMins === 1 ? '' : 's'}`;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
      {/* Square/Rectangle Box Container */}
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col border border-slate-200">

        {/* Top Header Banner */}
        <div className={`px-6 py-5 text-white flex-shrink-0 ${isDelivered ? 'bg-gradient-to-r from-emerald-600 to-teal-700' : 'bg-gradient-to-r from-slate-900 to-slate-800'}`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-wider bg-white/20 px-2.5 py-1 rounded-lg">{fulfillment.order_id}</span>
            <button onClick={onClose} className="text-white hover:text-slate-200 text-lg font-bold w-7 h-7 rounded-full bg-white/10 flex items-center justify-center transition">✕</button>
          </div>
          <p className="text-xs font-semibold opacity-80">{headerTitle}</p>
          <h2 className="text-2xl font-black mt-0.5">{headerSubtitle}</h2>
        </div>

        {/* Square Map Viewport */}
        <div className="relative w-full h-72 bg-slate-100 flex-shrink-0 border-b border-slate-200">
          <div ref={mapContainerRef} className="w-full h-full" />
        </div>

        {/* Delivery Details Card */}
        <div className="p-5 space-y-4 bg-slate-50 flex-1">
          {/* Rider Card */}
          <div className="bg-white rounded-2xl p-4 shadow-xs border border-slate-200 flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 flex items-center justify-center text-2xl flex-shrink-0 border border-emerald-100">
              {vehicleEmoji}
            </div>
            <div className="flex-1">
              <p className="font-black text-slate-900 text-sm">Meet {riderName}, your rider</p>
              <p className="text-[11px] text-slate-500 font-semibold">{fulfillment.vehicle_assigned} • Fast Delivery Partner</p>
            </div>
            <span className="bg-emerald-100 text-emerald-800 font-black text-[10px] px-2.5 py-1 rounded-full">
              {isDelivered ? 'Delivered' : 'On Route'}
            </span>
          </div>

          {/* Destination info */}
          <div className="bg-white rounded-2xl p-4 shadow-xs border border-slate-200 text-xs space-y-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">📍 Delivering to</p>
            <p className="font-bold text-slate-900">{fulfillment.customer_name || 'Customer'}</p>
            <p className="text-slate-500 truncate">{fulfillment.customer_address}</p>
          </div>
        </div>

        {/* Footer Order Total & Close Button */}
        <div className="flex-shrink-0 bg-white border-t border-slate-200 px-6 py-4 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Amount</p>
            <p className="text-base font-black text-slate-900">₹{fulfillment.order_total_inr ?? '—'}</p>
          </div>
          <button 
            onClick={onClose} 
            className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-6 py-2.5 rounded-xl text-xs transition shadow-md"
          >
            Close Tracking
          </button>
        </div>

      </div>
    </div>
  );
}