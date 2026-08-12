const swaggerJsdoc = require('swagger-jsdoc');

const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Excelsior Technologies AI Hackathon 2026 - Fulfillment API',
            version: '1.0.0',
            description: 'Fast E-Commerce Order Fulfillment & Multi-Warehouse Allocation Engine API Documentation'
        },
        servers: [{ url: 'http://localhost:5000' }]
    },
    apis: ['./routes/*.js', './controllers/*.js'],
};

const swaggerSpec = swaggerJsdoc(options);
module.exports = swaggerSpec;