'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function UploadPage() {
  const [jsonInput, setJsonInput] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => setJsonInput(event.target.result);
      reader.readAsText(file);
    }
  };

 const handleProcess = async () => {
    try {
      setLoading(true);
      const parsedData = JSON.parse(jsonInput);
      const response = await fetch('http://localhost:5000/api/orders/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedData)
      });
      const data = await response.json();
      
      if (response.ok) {
        // Merge with existing saved fulfillments so all orders show up
        const existingSaved = localStorage.getItem('fulfillment_result');
        if (existingSaved) {
          try {
            const parsedExisting = JSON.parse(existingSaved);
            data.defined_warehouse_fulfillments = [
              ...(parsedExisting.defined_warehouse_fulfillments || []),
              ...(data.defined_warehouse_fulfillments || [])
            ];
          } catch (e) {}
        }

        localStorage.setItem('fulfillment_result', JSON.stringify(data));
        setLoading(false);
        alert('Bulk orders processed and allocated successfully!');
        router.push('/');
      } else {
        setLoading(false);
        alert(data.error || 'Failed to process orders.');
      }
    } catch (err) {
      setLoading(false);
      alert('Invalid JSON format or backend connection error.');
    }
  };

  const loadSampleJson = () => {
    const sample = {
      "bulk_orders": [
        {
          "order_id": "ORD-AHM-901",
          "customer_name": "Ramesh Patel",
          "order_priority": "HIGH",
          "delivery_destination": {
            "address": "CG Road, Navrangpura, Ahmedabad",
            "lat": 23.0258,
            "lng": 72.5584
          },
          "delivery_deadline": "2026-08-08T16:00:00Z",
          "items": [
            { "sku": "SKU-0042", "quantity": 3 },
            { "sku": "SKU-0512", "quantity": 1 }
          ]
        },
        {
          "order_id": "ORD-AHM-902",
          "customer_name": "Priya Shah",
          "order_priority": "STANDARD",
          "delivery_destination": {
            "address": "Science City Road, Ahmedabad",
            "lat": 23.0754,
            "lng": 72.5086
          },
          "delivery_deadline": "2026-08-08T18:30:00Z",
          "items": [
            { "sku": "SKU-0890", "quantity": 2 }
          ]
        }
      ]
    };
    setJsonInput(JSON.stringify(sample, null, 2));
  };

  return (
    <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 shadow-xs">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-xl font-black text-slate-900">📥 Judge Bulk Orders JSON Dropzone</h2>
          <p className="text-xs text-slate-500 mt-1">Upload or paste judge JSON files to instantly execute multi-warehouse allocation.</p>
        </div>
        <button 
          onClick={loadSampleJson}
          className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold px-4 py-2 rounded-xl transition border border-emerald-200"
        >
          Load Sample JSON 📋
        </button>
      </div>

      <input 
        type="file" 
        accept=".json" 
        onChange={handleFileUpload} 
        className="block w-full text-xs text-slate-500 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-emerald-600 file:text-white hover:file:bg-emerald-500 mb-4 cursor-pointer"
      />

      <textarea 
        rows="12" 
        value={jsonInput} 
        onChange={(e) => setJsonInput(e.target.value)}
        placeholder="Paste raw bulk orders JSON here..."
        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs font-mono text-slate-800 focus:outline-none focus:border-emerald-500 mb-6 resize-none shadow-xs"
      />

      <button 
        onClick={handleProcess} 
        disabled={loading}
        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-black py-3.5 rounded-xl transition shadow-md disabled:opacity-50 text-sm"
      >
        {loading ? 'Processing Allocations & Updating Fleet...' : '🚀 Execute Fulfillment Engine'}
      </button>
    </div>
  );
}