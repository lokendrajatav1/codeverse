const { z } = require('zod');
const { ORDER_STATUSES } = require('../models/Order');
const { objectIdSchema, queryNumberSchema } = require('./common');

function parseDateQuery(isEndOfDay = false) {
  return z
    .string()
    .trim()
    .transform((val, ctx) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        const suffix = isEndOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
        const parsed = new Date(`${val}${suffix}`);
        if (Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(val)) {
          ctx.addIssue({ code: 'custom', message: 'Invalid calendar date' });
          return z.NEVER;
        }
        return parsed;
      }

      const timestamp = Date.parse(val);
      if (Number.isNaN(timestamp)) {
        ctx.addIssue({ code: 'custom', message: 'Invalid date format' });
        return z.NEVER;
      }
      return new Date(timestamp);
    });
}

const placeOrderSchema = {
  body: z
    .object({
      items: z
        .array(
          z
            .object({
              productId: objectIdSchema,
              quantity: z
                .number({ error: 'Quantity must be a valid integer' })
                .int('Quantity must be an integer')
                .min(1, 'Quantity must be at least 1')
                .max(10000, 'Quantity cannot exceed 10000 per item'),
            })
            .strict()
        )
        .min(1, 'Order must contain at least one item')
        .max(50, 'Order cannot exceed 50 line items'),
    })
    .strict(),
};

const listMyOrdersSchema = {
  query: z.object({
    page: queryNumberSchema({ integer: true, min: 1 }).optional().default(1),
    limit: queryNumberSchema({ integer: true, min: 1, max: 100 }).optional().default(10),
    status: z.enum(ORDER_STATUSES).optional(),
  }),
};

const listAllOrdersSchema = {
  query: z
    .object({
      page: queryNumberSchema({ integer: true, min: 1 }).optional().default(1),
      limit: queryNumberSchema({ integer: true, min: 1, max: 100 }).optional().default(10),
      status: z.enum(ORDER_STATUSES).optional(),
      customerId: objectIdSchema.optional(),
      from: parseDateQuery(false).optional(),
      to: parseDateQuery(true).optional(),
    })
    .refine((q) => !q.from || !q.to || q.from <= q.to, {
      message: 'from date cannot be later than to date',
      path: ['from'],
    }),
};

const updateOrderStatusSchema = {
  params: z.object({ id: objectIdSchema }),
  body: z
    .object({
      status: z.enum(ORDER_STATUSES, {
        error: `Status must be one of: ${ORDER_STATUSES.join(', ')}`,
      }),
    })
    .strict(),
};

module.exports = {
  placeOrderSchema,
  listMyOrdersSchema,
  listAllOrdersSchema,
  updateOrderStatusSchema,
};
