// CityFlow Express server — mounts all API routes and handles errors
require('dotenv').config();
const express = require('express');
const cors = require('cors');

const assetsRouter = require('./routes/assets');
const workordersRouter = require('./routes/workorders');
const serviceRequestsRouter = require('./routes/servicerequests');
const dashboardRouter = require('./routes/dashboard');
const staffRouter = require('./routes/staff');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());
app.use(cors({ origin: allowedOrigins }));
app.use(express.json());

// Request logger
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`[${req.method}] ${req.path} → ${res.statusCode} (${Date.now() - start}ms)`);
  });
  next();
});

// Mount routes
app.use('/api/assets', assetsRouter);
app.use('/api/workorders', workordersRouter);
app.use('/api/servicerequests', serviceRequestsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/staff', staffRouter);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// 500 error handler
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.stack);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

app.listen(PORT, () => {
  console.log(`[SERVER] CityFlow API running on port ${PORT}`);
});
