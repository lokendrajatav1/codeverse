const Product = require('../models/Product');
const AppError = require('../utils/AppError');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolveSortStage({ sort, sortBy, order }) {
  if (sortBy) {
    const dir = order === 'asc' ? 1 : -1;
    return { [sortBy]: dir, _id: dir };
  }

  const sortMap = {
    price_asc: { price: 1, _id: 1 },
    price_desc: { price: -1, _id: 1 },
    oldest: { createdAt: 1, _id: 1 },
    newest: { createdAt: -1, _id: -1 },
  };
  return sortMap[sort] || sortMap.newest;
}

/**
 * Create a new product (admin).
 */
async function createProduct(payload) {
  const existing = await Product.findOne({ sku: payload.sku }).lean();
  if (existing) {
    throw new AppError(`Product with SKU "${payload.sku}" already exists.`, 409);
  }

  const product = await Product.create(payload);
  return product.toJSON();
}

/**
 * List products with pagination, keyword search, category/price filters, and sorting.
 * Public/customers only see active products; admins may opt in to inactive records.
 */
async function listProducts(query, viewer = null) {
  const filter = {};
  const isAdmin = viewer && viewer.role === 'admin';

  if (isAdmin && query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true';
  } else if (!(isAdmin && query.includeInactive === 'true')) {
    filter.isActive = true;
  }

  if (query.category) {
    filter.category = new RegExp(`^${escapeRegex(query.category)}$`, 'i');
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.price = {};
    if (query.minPrice !== undefined) {
      filter.price.$gte = query.minPrice;
    }
    if (query.maxPrice !== undefined) {
      filter.price.$lte = query.maxPrice;
    }
  }

  const keyword = query.search || query.q;
  if (keyword) {
    const regex = new RegExp(escapeRegex(keyword), 'i');
    filter.$or = [
      { name: regex },
      { description: regex },
      { sku: regex },
      { category: regex },
    ];
  }

  const page = query.page || 1;
  const limit = query.limit || 10;
  const skip = (page - 1) * limit;
  const sortStage = resolveSortStage(query);

  const [items, total] = await Promise.all([
    Product.find(filter).select('-__v').sort(sortStage).skip(skip).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

/**
 * Retrieve a single product by ID. Inactive products are hidden from non-admins.
 */
async function getProductById(productId, viewer = null) {
  const product = await Product.findById(productId).select('-__v').lean();
  const isAdmin = viewer && viewer.role === 'admin';

  if (!product || (!product.isActive && !isAdmin)) {
    throw new AppError('Product not found.', 404);
  }

  return product;
}

/**
 * Update product fields (admin).
 */
async function updateProduct(productId, updates) {
  if (updates.sku) {
    const conflict = await Product.findOne({
      sku: updates.sku,
      _id: { $ne: productId },
    }).lean();
    if (conflict) {
      throw new AppError(`Product with SKU "${updates.sku}" already exists.`, 409);
    }
  }

  const product = await Product.findByIdAndUpdate(productId, updates, {
    returnDocument: 'after',
    runValidators: true,
  })
    .select('-__v')
    .lean();

  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  return product;
}

/**
 * Soft-deactivate a product so existing order history remains intact (admin).
 */
async function deactivateProduct(productId) {
  const product = await Product.findByIdAndUpdate(
    productId,
    { $set: { isActive: false } },
    { returnDocument: 'after' }
  )
    .select('-__v')
    .lean();

  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  return product;
}

module.exports = {
  createProduct,
  listProducts,
  getProductById,
  updateProduct,
  deactivateProduct,
};
