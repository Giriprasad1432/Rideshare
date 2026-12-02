const mongoose = require('mongoose');

function isStandaloneTransactionUnsupported(error) {
  return (
    error &&
    typeof error.message === 'string' &&
    error.message.includes('Transaction numbers are only allowed on a replica set member or mongos')
  );
}

/**
 * Runs work inside a MongoDB transaction when supported (replica set / Atlas),
 * falling back to non-transactional execution on local standalone mongod.
 * @template T
 * @param {(session: import('mongoose').ClientSession | null) => Promise<T>} work
 * @returns {Promise<T>}
 */
async function runWithOptionalTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (isStandaloneTransactionUnsupported(error)) {
      return work(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  runWithOptionalTransaction,
};

