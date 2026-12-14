const { z } = require('zod');

const registerSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
      email: z.string().trim().toLowerCase().email('Valid email is required'),
      password: z.string().min(6, 'Password must be at least 6 characters').max(128),
    })
    .strict(),
};

const loginSchema = {
  body: z
    .object({
      email: z.string().trim().toLowerCase().email('Valid email is required'),
      password: z.string().min(1, 'Password is required'),
    })
    .strict(),
};

module.exports = {
  registerSchema,
  loginSchema,
};
