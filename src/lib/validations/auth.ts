import z from "zod";

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const PHONE_NUMBER_ERROR_MESSAGE =
  "Số điện thoại không hợp lệ (gồm 10–11 chữ số, bắt đầu bằng 0 hoặc +84).";

export function normalizePhoneNumber(value: string): string {
  return value.trim().replace(/[\s.-]+/g, "");
}

export function isValidOptionalPhoneNumber(value: string): boolean {
  const normalized = normalizePhoneNumber(value);
  if (!normalized) return true;
  return /^(?:0|\+84)[1-9]\d{8,9}$/.test(normalized);
}

export const optionalPhoneNumberSchema = z
  .string()
  .trim()
  .max(20, "Số điện thoại không được vượt quá 20 ký tự")
  .refine(isValidOptionalPhoneNumber, PHONE_NUMBER_ERROR_MESSAGE)
  .transform((value) => normalizePhoneNumber(value));

export const sendRegisterOtpSchema = z.object({
    name: z.string().trim().min(2, "Họ và tên phải có ít nhất 2 ký tự").max(100, "Họ và tên tối đa 100 ký tự"),
    email: z.string().trim().email("Địa chỉ email không hợp lệ").toLowerCase(),
    password: z.string().min(8, "Mật khẩu phải có ít nhất 8 ký tự"),
    role: z.enum(["student", "instructor"]),
    teacherSecretCode: z.string().optional(),
});

export const registerSchema = sendRegisterOtpSchema.extend({
    otp: z.string().trim().regex(/^\d{6}$/, "Mã xác thực OTP phải gồm đúng 6 chữ số"),
});

export const loginSchema = z.object({
    email: z.string().trim().email("Invalid email address").toLowerCase(),
    password: z.string().min(1, "Please enter your password"),
})

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address")
    .toLowerCase(),
});

export const resetPasswordSchema = z.object({
    token: z.string().min(1, "Invalid password reset link"),
    password: z.string().min(8,"Password must be at least 8 characters"),
    confirmPassword: z.string().min(1,"Please confirm your password"),
})
.refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
});

export const adminCreateUserSchema = z.object({
  name: z.string().trim().min(2, "Họ và tên tối thiểu 2 ký tự").max(100, "Họ và tên tối đa 100 ký tự"),
  email: z.string().trim().email("Địa chỉ email không hợp lệ").toLowerCase(),
  phone_number: optionalPhoneNumberSchema.optional().default(""),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự"),
  role: z.enum(["admin", "instructor", "student"], {
    message: "Vai trò phải là admin, instructor hoặc student",
  }),
  status: z.enum(["active", "disabled"]).default("active"),
});

export const adminUpdateUserSchema = z.object({
  name: z.string().trim().min(2, "Họ và tên tối thiểu 2 ký tự").max(100, "Họ và tên tối đa 100 ký tự").optional(),
  phone_number: optionalPhoneNumberSchema.optional(),
  password: z.string().min(6, "Mật khẩu mới tối thiểu 6 ký tự").optional().or(z.literal("")),
  role: z.enum(["admin", "instructor", "student"]).optional(),
  status: z.enum(["active", "disabled"]).optional(),
  action: z.enum(["restore"]).optional(),
  unlock: z.boolean().optional(),
});