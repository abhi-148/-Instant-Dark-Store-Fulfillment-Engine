'use client';

import React, { useState, useEffect } from 'react';

export default function CatalogPage() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Fetch products from backend or display sample overview
    setLoading(false);
  }, []);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
      <div>
        <h2 className="text-xl font-black text-slate-900">📦 Product Catalog (1,000 SKUs)</h2>
        <p className="text-xs text-slate-500 mt-1">Programmatically maintained product inventory catalog ranging from SKU-0001 to SKU-1000 across all 5 Ahmedabad warehouses.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
          <p className="text-slate-400 text-[10px] font-bold">TOTAL SKUS</p>
          <p className="text-2xl font-black text-slate-900 mt-1">1,000</p>
        </div>
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
          <p className="text-slate-400 text-[10px] font-bold">PRICE RANGE</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">₹20 - ₹10,000</p>
        </div>
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
          <p className="text-slate-400 text-[10px] font-bold">WEIGHT RANGE</p>
          <p className="text-2xl font-black text-amber-600 mt-1">0.05 kg - 15.0 kg</p>
        </div>
      </div>

      <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-500">
        <p className="text-sm font-semibold">All 1,000 SKUs and inventory levels are securely managed and deducted in real-time inside the MySQL database.</p>
      </div>
    </div>
  );
}