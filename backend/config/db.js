const mongoose = require('mongoose');
const dbConfig = require('./db.json');

async function dropLegacyPhoneIndexIfPresent(collection, model) {
  try {
    const indexes = await collection.indexes();
    const legacyPhoneIdx = indexes.find(
      (idx) => idx.name === 'phone_1' && !idx.partialFilterExpression
    );
    if (legacyPhoneIdx) {
      await collection.dropIndex('phone_1');
      await model.syncIndexes();
      console.log(`Migrated legacy phone_1 index on ${collection.collectionName}`);
    }
  } catch (error) {
    if (error.codeName !== 'NamespaceNotFound' && error.code !== 26) {
      console.warn(`Index migration notice (${collection.collectionName}):`, error.message);
    }
  }
}

async function ensureAuthIndexes() {
  const User = require('../models/User');
  const OtpChallenge = require('../models/OtpChallenge');
  await Promise.all([
    dropLegacyPhoneIndexIfPresent(User.collection, User),
    dropLegacyPhoneIndexIfPresent(OtpChallenge.collection, OtpChallenge),
  ]);
}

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
  await ensureAuthIndexes();
  console.log(`MongoDB connected: ${connection.connection.host}/${connection.connection.name}`);
  return connection;
}

module.exports = connectDB;
