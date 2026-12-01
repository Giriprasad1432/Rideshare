const mongoose = require('mongoose');
const dbConfig = require('./db.json');

/**
 * Connects to MongoDB using MONGO_URI env var or config/db.json fallback.
 * @returns {Promise<typeof mongoose>}
 */
async function connectDB() {
  const mongoUri = process.env.MONGO_URI || dbConfig.mongoUri;
  if (!mongoUri) {
    throw new Error('MongoDB connection URI is not configured');
  }

  const connection = await mongoose.connect(mongoUri);
  console.log(`MongoDB connected: ${connection.connection.host}/${connection.connection.name}`);
  return connection;
}

module.exports = connectDB;

