const mongoose = require('mongoose');

const { Schema } = mongoose;

const refreshTokenSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required'],
    },
    tokenHash: {
      type: String,
      required: [true, 'tokenHash is required'],
    },
    expiresAt: {
      type: Date,
      required: [true, 'expiresAt is required'],
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'refreshTokens',
    timestamps: true,
  }
);

refreshTokenSchema.index({ tokenHash: 1 }, { unique: true });
refreshTokenSchema.index({ userId: 1 });
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RefreshToken', refreshTokenSchema);

