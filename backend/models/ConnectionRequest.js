const mongoose = require('mongoose');

const { Schema } = mongoose;

const CONNECTION_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED'];
const CONNECTION_DIRECTIONS = ['USER_TO_GROUP', 'GROUP_TO_USER', 'MATCH_SUGGESTION'];

const connectionRequestSchema = new Schema(
  {
    travelGroupId: {
      type: Schema.Types.ObjectId,
      ref: 'TravelGroup',
      required: [true, 'travelGroupId is required'],
    },
    requesterId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'requesterId (verified user) is required'],
    },
    travelRequestId: {
      type: Schema.Types.ObjectId,
      ref: 'TravelRequest',
      required: [true, 'travelRequestId is required'],
    },
    direction: {
      type: String,
      enum: CONNECTION_DIRECTIONS,
      default: 'USER_TO_GROUP',
      required: true,
    },
    requesterAccepted: {
      type: Boolean,
      default() {
        return this.direction === 'USER_TO_GROUP';
      },
      required: true,
    },
    groupAccepted: {
      type: Boolean,
      default() {
        return this.direction === 'GROUP_TO_USER';
      },
      required: true,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: CONNECTION_STATUSES,
      default: 'PENDING',
      required: true,
    },
    expiresAt: {
      type: Date,
      required: [true, 'expiresAt is required'],
    },
  },
  {
    collection: 'connectionRequests',
    timestamps: true,
  }
);

connectionRequestSchema.methods.isMutuallyAccepted = function () {
  return Boolean(this.requesterAccepted && this.groupAccepted);
};

connectionRequestSchema.statics.STATUSES = Object.freeze({
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
});

connectionRequestSchema.statics.DIRECTIONS = Object.freeze({
  USER_TO_GROUP: 'USER_TO_GROUP',
  GROUP_TO_USER: 'GROUP_TO_USER',
  MATCH_SUGGESTION: 'MATCH_SUGGESTION',
});

connectionRequestSchema.index({ travelGroupId: 1, status: 1 });
connectionRequestSchema.index({ requesterId: 1, status: 1 });
connectionRequestSchema.index(
  { travelGroupId: 1, requesterId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'PENDING' },
    name: 'unique_pending_connection_per_user_group',
  }
);
connectionRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('ConnectionRequest', connectionRequestSchema);

