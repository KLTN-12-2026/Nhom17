import mongoose, { models, Schema, Document } from "mongoose";

export interface IEmailVerificationOtp extends Document {
  email: string;
  otp_hash: string;
  attempts: number;
  last_sent_at: Date;
  expires_at: Date;
  createdAt: Date;
  updatedAt: Date;
}

const EmailVerificationOtpSchema = new Schema<IEmailVerificationOtp>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    otp_hash: {
      type: String,
      required: true,
      trim: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    last_sent_at: {
      type: Date,
      default: Date.now,
    },
    expires_at: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

// TTL index: Tự động xóa bản ghi OTP sau khi hết hạn
EmailVerificationOtpSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

export const EmailVerificationOtp =
  models.EmailVerificationOtp ||
  mongoose.model<IEmailVerificationOtp>(
    "EmailVerificationOtp",
    EmailVerificationOtpSchema,
  );

