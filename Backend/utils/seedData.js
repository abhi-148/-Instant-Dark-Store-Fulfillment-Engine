const pool = require('../config/db');

async function initializeDatabaseAndSeed() {
    try {
        // 1. Create Tables if not exist
        await pool.query(`
            CREATE TABLE IF NOT EXISTS warehouses (
                warehouse_id VARCHAR(50) PRIMARY KEY,
                warehouse_name VARCHAR(100) NOT NULL,
                lat DECIMAL(10, 6) NOT NULL,
                lng DECIMAL(10, 6) NOT NULL
            );
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS vehicles (
                vehicle_id VARCHAR(50),
                warehouse_id VARCHAR(50),
                vehicle_type VARCHAR(30),
                status VARCHAR(20) DEFAULT 'FREE',
                next_free_time DATETIME NULL,
                current_order_id VARCHAR(50) NULL,
                PRIMARY KEY (vehicle_id, warehouse_id),
                FOREIGN KEY (warehouse_id) REFERENCES warehouses(warehouse_id)
            );
        `);

        // Safety net: if the vehicles table already existed from before this
        // feature was added, current_order_id may be missing. Add it if so.
        const [colCheck] = await pool.query(`
            SELECT COUNT(*) as count FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vehicles' AND COLUMN_NAME = 'current_order_id'
        `);
        if (colCheck[0].count === 0) {
            await pool.query(`ALTER TABLE vehicles ADD COLUMN current_order_id VARCHAR(50) NULL`);
            console.log('Migrated vehicles table: added current_order_id column.');
        }

        await pool.query(`
            CREATE TABLE IF NOT EXISTS products (
                sku VARCHAR(50) PRIMARY KEY,
                name VARCHAR(150) NOT NULL,
                price_inr DECIMAL(10, 2) NOT NULL,
                weight_kg DECIMAL(6, 2) NOT NULL
            );
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS warehouse_stock (
                warehouse_id VARCHAR(50),
                sku VARCHAR(50),
                stock INT NOT NULL,
                PRIMARY KEY (warehouse_id, sku),
                FOREIGN KEY (warehouse_id) REFERENCES warehouses(warehouse_id),
                FOREIGN KEY (sku) REFERENCES products(sku)
            );
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS pending_orders (
                order_id VARCHAR(50) PRIMARY KEY,
                customer_name VARCHAR(100),
                order_priority VARCHAR(20),
                delivery_address TEXT,
                lat DECIMAL(10, 6),
                lng DECIMAL(10, 6),
                items_json TEXT,
                warehouse_id VARCHAR(50),
                status VARCHAR(20) DEFAULT 'PENDING',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (warehouse_id) REFERENCES warehouses(warehouse_id)
            );
        `);

        // Custom, user-configurable delivery charges (₹/km + handling fee)
        // for bikes (HIGH priority) and vans (STANDARD priority).
        await pool.query(`
            CREATE TABLE IF NOT EXISTS delivery_rate_settings (
                id INT PRIMARY KEY DEFAULT 1,
                bike_rate_per_km DECIMAL(6, 2) NOT NULL DEFAULT 8.00,
                van_rate_per_km DECIMAL(6, 2) NOT NULL DEFAULT 15.00,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            );
        `);
        await pool.query(`
           INSERT IGNORE INTO delivery_rate_settings (id, bike_rate_per_km, van_rate_per_km)
VALUES (1, 8.00, 15.00);
        `);

        // Keeps a small history of manual "mark delivered / free vehicle" actions,
        // so we know which order a vehicle last completed.
        await pool.query(`
            CREATE TABLE IF NOT EXISTS delivery_log (
                id INT AUTO_INCREMENT PRIMARY KEY,
                order_id VARCHAR(50),
                vehicle_id VARCHAR(50),
                warehouse_id VARCHAR(50),
                delivered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // 2. Seed Warehouses
        const [whRows] = await pool.query('SELECT COUNT(*) as count FROM warehouses');
        if (whRows[0].count === 0) {
            const warehouses = [
                ['WH-THALTEJ', 'Thaltej Warehouse', 23.0497, 72.5176],
                ['WH-NARODA', 'Naroda Warehouse', 23.0691, 72.6713],
                ['WH-GOTA', 'Gota Warehouse', 23.1028, 72.5325],
                ['WH-VAISHNODEVI', 'Vaishnodevi Warehouse', 23.1294, 72.5447],
                ['WH-VASTRAL', 'Vastral Warehouse', 23.0039, 72.6631]
            ];
            for (let wh of warehouses) {
                await pool.query('INSERT IGNORE INTO warehouses (warehouse_id, warehouse_name, lat, lng) VALUES (?, ?, ?, ?)', wh);

                // Seed Fleet (3 Bikes + 2 Vans)
                for (let i = 1; i <= 3; i++) {
                    await pool.query('INSERT IGNORE INTO vehicles (vehicle_id, warehouse_id, vehicle_type, status) VALUES (?, ?, "EXPRESS-BIKE", "FREE")', [`EXPRESS-BIKE-0${i}`, wh[0]]);
                }
                for (let i = 1; i <= 2; i++) {
                    await pool.query('INSERT IGNORE INTO vehicles (vehicle_id, warehouse_id, vehicle_type, status) VALUES (?, ?, "VAN", "FREE")', [`VAN-0${i}`, wh[0]]);
                }
            }
            console.log('Warehouses & Vehicles seeded successfully.');
        }

        // 3. Seed 1,000 Products & Stock
        const [prodRows] = await pool.query('SELECT COUNT(*) as count FROM products');
        if (prodRows[0].count === 0) {
            console.log('Seeding 1,000 Products and Warehouse Stock (takes a few seconds)...');
            const [warehouses] = await pool.query('SELECT warehouse_id FROM warehouses');

            for (let i = 1; i <= 1000; i++) {
                const sku = `SKU-${String(i).padStart(4, '0')}`;
                const name = `Product Item ${i}`;
                const price = (Math.random() * 9980 + 20).toFixed(2);
                const weight = (Math.random() * 14.95 + 0.05).toFixed(2);

                await pool.query('INSERT INTO products (sku, name, price_inr, weight_kg) VALUES (?, ?, ?, ?)', [sku, name, price, weight]);

                for (let wh of warehouses) {
                    const stock = Math.floor(Math.random() * 50) + 10;
                    await pool.query('INSERT INTO warehouse_stock (warehouse_id, sku, stock) VALUES (?, ?, ?)', [wh.warehouse_id, sku, stock]);
                }
            }
            console.log('1,000 Products & Stock seeded successfully!');
        }
    } catch (error) {
        console.error('Database seeding error:', error);
    }
}

module.exports = initializeDatabaseAndSeed;