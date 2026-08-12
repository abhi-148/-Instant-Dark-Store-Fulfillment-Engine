const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./swagger');
const orderRoutes = require('./routes/orderRoutes');
const settingsRoutes = require('./routes/settingsRoutes');   // ADDED
const initializeDatabaseAndSeed = require('./utils/seedData');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(cors());

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use('/api/orders', orderRoutes);
app.use('/api/settings', settingsRoutes);   // ADDED — this line was missing

const PORT = process.env.PORT || 5000;

app.listen(PORT, async () => {
    await initializeDatabaseAndSeed();
    console.log(`Server running on port ${PORT}`);
    console.log(`Swagger Docs available at http://localhost:${PORT}/api-docs`);
});