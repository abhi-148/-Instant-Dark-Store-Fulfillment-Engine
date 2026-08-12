# Excelsior Instant Dark Store Fulfillment Engine (Ahmedabad Hub)

An instant e-commerce order fulfillment and multi-warehouse inventory allocation engine inspired by quick-commerce giants like Blinkit and Zepto, specifically optimized for Ahmedabad dark store logistics.

---

## ⚡ Core Functionality

### Backend Architecture
* **Geospatial Warehouse Allocation**: Automatically calculates the nearest warehouse to the customer destination using the **Haversine formula** (`calculateDistance`).
* **Priority-Based Fleet Routing**: High-priority orders are instantly assigned to Express Bikes (`EXPRESS-BIKE`), while standard-priority orders are routed to delivery Vans (`VAN`).
* **Real-Time Inventory & Stock Management**: Automatically checks and deducts stock in real-time across 1,000 SKUs distributed across 5 Ahmedabad warehouses (`warehouse_stock`).
* **Automated Fleet Lifecycle & Timers**: Manages vehicle statuses (`FREE` / `BUSY`) with exact round-trip calculation, busy-time estimation, and automatic timer expiration (`/api/orders/check-timers`).
* **Dynamic Delivery Pricing**: Configurable per-km rates for bikes and vans via the settings API and database (`delivery_rate_settings`).

### Frontend Architecture
* **Live Operations Dashboard**: Features real-time countdown timers (`Xm Ys left`), status badges, order value calculation (Product Value + Delivery Charge), filtering, and pagination.
* **Interactive Live Map Tracking**: Blinkit/Zepto-style real-time simulation of rider movement along a curved route between the warehouse and customer destination using Leaflet.js & OpenStreetMap.
* **Bulk Order JSON Ingestion**: Dropzone and drop-in support to process multi-order batch files instantly.
* **Warehouse & Fleet Management UI**: Real-time overview of all 5 hubs, vehicle statuses, and pending queues with manual rider override capabilities.
* **Dark / Light Mode Toggle**: Seamless theme switching with persistent localStorage state support.

---

## 📂 Project Folder Structure

```text
Hackathon-07/
├── backend/
│   ├── config/
│   │   └── db.js                 # MySQL connection pool configuration
│   ├── controllers/
│   │   ├── orderController.js    # Core fulfillment, vehicle assignment & timer logic
│   │   └── settingsController.js # Delivery rate settings handlers
│   ├── routes/
│   │   ├── orderRoutes.js        # Order processing, status lookup, and timer endpoints
│   │   └── settingsRoutes.js     # Rate configuration routes
│   ├── server.js                 # Express server setup, database seeding & Swagger docs
│   └── package.json
│
└── frontend/
    ├── app/
    │   ├── catalog/
    │   │   └── page.jsx          # SKU Catalog view (1,000 SKUs overview)
    │   ├── components/
    │   │   ├── LiveTrackingModal.tsx # Leaflet interactive map modal with animated rider
    │   │   └── Navbar.tsx        # Navigation header with Dark/Light mode toggle
    │   ├── upload/
    │   │   └── page.jsx          # Judge JSON upload dropzone
    │   ├── warehouses/
    │   │   └── page.jsx          # Warehouse and fleet monitoring dashboard
    │   ├── globals.css           # Global Tailwind CSS styles
    │   ├── layout.tsx            # Root layout wrapper
    │   └── page.tsx              # Main live operations dashboard
    └── package.json