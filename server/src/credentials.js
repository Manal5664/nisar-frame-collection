import bcrypt from 'bcryptjs';
import { z } from 'zod';

export const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
export const passwordSchema = z.string().min(10, 'Password must be at least 10 characters.').max(128);

export async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}
