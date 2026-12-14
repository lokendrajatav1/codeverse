const { z } = require('zod');
const { objectIdSchema, queryNumberSchema } = require('./common');

const createProductSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(150),
      description: z.string().trim().max(2000).optional().default(''),
      price: z
        .number({ error: 'Price must be a valid number' })
        .finite()
        .min(0, 'Price cannot be negative'),
      stockQuantity: z
        .number({ error: 'Stock quantity must be a valid integer' })
        .int('Stock quantity must be an integer')
        .min(0, 'Stock quantity cannot be negative'),
      sku: z.string().trim().min(2, 'SKU must be at least 2 characters').max(64).toUpperCase(),
      category: z.string().trim().min(2, 'Category is required').max(80),
      isActive: z.boolean().optional().default(true),
    })
    .strict(),
};

const updateProductSchema = {
  params: z.object({ id: objectIdSchema }),
  body: z
    .object({
      name: z.string().trim().min(2).max(150).optional(),
      description: z.string().trim().max(2000).optional(),
      price: z
        .number({ error: 'Price must be a valid number' })
        .finite()
        .min(0, 'Price cannot be negative')
        .optional(),
      stockQuantity: z
        .number({ error: 'Stock quantity must be a valid integer' })
        .int('Stock quantity must be an integer')
        .min(0, 'Stock quantity cannot be negative')
        .optional(),
      sku: z.string().trim().min(2).max(64).toUpperCase().optional(),
      category: z.string().trim().min(2).max(80).optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    }),
};

const productIdParamSchema = {
  params: z.object({ id: objectIdSchema }),
};

const listProductsSchema = {
  query: z
    .object({
      page: queryNumberSchema({ integer: true, min: 1 }).optional().default(1),
      limit: queryNumberSchema({ integer: true, min: 1, max: 100 }).optional().default(10),
      search: z.string().trim().max(100).optional(),
      q: z.string().trim().max(100).optional(),
      category: z.string().trim().max(80).optional(),
      minPrice: queryNumberSchema({ min: 0 }).optional(),
      maxPrice: queryNumberSchema({ min: 0 }).optional(),
      sort: z.enum(['price_asc', 'price_desc', 'newest', 'oldest']).optional().default('newest'),
      sortBy: z.enum(['price', 'createdAt', 'name']).optional(),
      order: z.enum(['asc', 'desc']).optional().default('asc'),
      includeInactive: z.enum(['true', 'false']).optional(),
      isActive: z.enum(['true', 'false']).optional(),
    })
    .refine(
      (q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice,
      { message: 'minPrice cannot be greater than maxPrice', path: ['minPrice'] }
    ),
};

module.exports = {
  objectIdSchema,
  createProductSchema,
  updateProductSchema,
  productIdParamSchema,
  listProductsSchema,
};
