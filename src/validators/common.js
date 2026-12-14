const { z } = require('zod');

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Invalid MongoDB ObjectId');

/**
 * Parse and validate numeric query parameters strictly (rejects empty strings and arrays).
 * @param {{ integer?: boolean, min?: number, max?: number }} [options]
 */
function queryNumberSchema({ integer = false, min = 0, max } = {}) {
  return z.preprocess(
    (val) => {
      if (val === undefined) {
        return undefined;
      }
      if (typeof val !== 'string' || val.trim() === '') {
        return NaN;
      }
      return Number(val.trim());
    },
    z
      .number({ error: 'Must be a valid number' })
      .finite('Must be a finite number')
      .refine((n) => !integer || Number.isInteger(n), 'Must be an integer')
      .refine((n) => n >= min, `Must be at least ${min}`)
      .refine((n) => max === undefined || n <= max, `Cannot exceed ${max}`)
  );
}

module.exports = {
  objectIdSchema,
  queryNumberSchema,
};
