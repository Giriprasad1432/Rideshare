require('dotenv').config();

const http = require('http');
const cors = require('cors');
const express = require('express');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { getCorsOptions, resolveTrustProxy } = require('./config/network');
require('./models');

const authRoutes = require('./routes/authRoutes');
const travelRequestRoutes = require('./routes/travelRequestRoutes');
const groupRoutes = require('./routes/groupRoutes');
const matchingRoutes = require('./routes/matchingRoutes');
const connectionRoutes = require('./routes/connectionRoutes');
const journeyRoutes = require('./routes/journeyRoutes');
const { startMatchingLoop } = require('./services/matchingService');
const { initSocketServer } = require('./socket');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.set('trust proxy', resolveTrustProxy());
app.use(cors(getCorsOptions()));
app.use(express.json());

app.get('/health', (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? 'ok' : 'degraded',
    database: dbReady ? 'connected' : 'disconnected',
  });
});

app.use('/auth', authRoutes);
app.use('/requests', travelRequestRoutes);
app.use('/groups', groupRoutes);
app.use('/matching', matchingRoutes);
app.use('/connections', connectionRoutes);
app.use('/journeys', journeyRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const httpServer = http.createServer(app);

async function startServer() {
  try {
    await connectDB();
    initSocketServer(httpServer);
    startMatchingLoop();
    httpServer.listen(PORT, () => {
      console.log(`Rideshare backend listening on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { app, httpServer, startServer };
