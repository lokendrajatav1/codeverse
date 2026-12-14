const mongoose = require('mongoose');
const Product = require('../models/Product');
const { Order } = require('../models/Order');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const ALLOWED_STATUS_TRANSITIONS = {
  pending: ['confirmed', 'shipped', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: [],
  cancelled: [],
};

const TRANSACTION_TOPOLOGIES = new Set([
  'ReplicaSetWithPrimary',
  'ReplicaSetNoPrimary',
  'Sharded',
  'LoadBalanced',
]);
const TRANSACTION_SERVER_TYPES = new Set(['RSPrimary', 'Mongos', 'LoadBalancer']);

function normalizeItems(rawItems) {
  const quantitiesByProduct = new Map();
  for (const item of rawItems) {
    const existingQty = quantitiesByProduct.get(item.productId) || 0;
    quantitiesByProduct.set(item.productId, existingQty + item.quantity);
  }

  return Array.from(quantitiesByProduct.entries())
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((a, b) => a.productId.localeCompare(b.productId));
}

function supportsTransactions() {
  if (mongoose.connection.readyState !== 1) {
    throw new AppError('Database connection is not ready.', 503);
  }

  const description = mongoose.connection.getClient()?.topology?.description;
  if (!description) {
    throw new AppError('Database topology is unavailable.', 503);
  }

  if (TRANSACTION_TOPOLOGIES.has(description.type)) {
    return true;
  }

  for (const server of description.servers.values()) {
    if (TRANSACTION_SERVER_TYPES.has(server.type)) {
      return true;
    }
  }

  return false;
}

async function diagnoseProductAvailability(productId, requestedQty, session = null) {
  const product = await Product.findById(productId, null, session ? { session } : {}).lean();
  if (!product) {
    throw new AppError(`Product not found: ${productId}`, 404);
  }
  if (!product.isActive) {
    throw new AppError(`Product "${product.name}" is inactive and cannot be ordered.`, 400);
  }
  if (product.stockQuantity >= requestedQty) {
    throw new AppError(`Concurrent stock conflict for "${product.name}". Please retry.`, 409);
  }
  throw new AppError(
    `Insufficient stock for "${product.name}". Available: ${product.stockQuantity}, requested: ${requestedQty}.`,
    400
  );
}

function buildOrderLine(product, quantity) {
  const unitPrice = Number(product.price);
  const lineTotal = Number((unitPrice * quantity).toFixed(2));
  return {
    product: product._id,
    name: product.name,
    sku: product.sku,
    unitPrice,
    quantity,
    lineTotal,
  };
}

function computeGrandTotal(orderItems) {
  return Number(orderItems.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
}

async function reserveAndCreateOrderWithTransaction(customerId, items) {
  const session = await mongoose.startSession();
  let createdOrder = null;

  try {
    await session.withTransaction(async () => {
      const orderItems = [];
      for (const item of items) {
        const updatedProduct = await Product.findOneAndUpdate(
          {
            _id: item.productId,
            isActive: true,
            stockQuantity: { $gte: item.quantity },
          },
          { $inc: { stockQuantity: -item.quantity } },
          { session, returnDocument: 'after' }
        );

        if (!updatedProduct) {
          await diagnoseProductAvailability(item.productId, item.quantity, session);
        }

        orderItems.push(buildOrderLine(updatedProduct, item.quantity));
      }

      const [order] = await Order.create(
        [
          {
            customer: customerId,
            items: orderItems,
            grandTotal: computeGrandTotal(orderItems),
            status: 'pending',
          },
        ],
        { session }
      );
      createdOrder = order;
    });
  } finally {
    await session.endSession();
  }

  if (!createdOrder) {
    throw new AppError('Order creation failed.', 500);
  }

  return createdOrder.toJSON();
}

async function reserveAndCreateOrderStandalone(customerId, items) {
  const reserved = [];
  const orderItems = [];

  try {
    for (const item of items) {
      const updatedProduct = await Product.findOneAndUpdate(
        {
          _id: item.productId,
          isActive: true,
          stockQuantity: { $gte: item.quantity },
        },
        { $inc: { stockQuantity: -item.quantity } },
        { returnDocument: 'after' }
      );

      if (!updatedProduct) {
        await diagnoseProductAvailability(item.productId, item.quantity);
      }

      reserved.push(item);
      orderItems.push(buildOrderLine(updatedProduct, item.quantity));
    }

    const order = await Order.create({
      customer: customerId,
      items: orderItems,
      grandTotal: computeGrandTotal(orderItems),
      status: 'pending',
    });

    return order.toJSON();
  } catch (err) {
    if (reserved.length > 0) {
      const rollbackResults = await Promise.allSettled(
        reserved.map((item) =>
          Product.updateOne({ _id: item.productId }, { $inc: { stockQuantity: item.quantity } })
        )
      );
      const failedRollbacks = rollbackResults
        .map((result, idx) =>
          result.status === 'rejected'
            ? { productId: reserved[idx].productId, message: result.reason?.message }
            : null
        )
        .filter(Boolean);
      if (failedRollbacks.length > 0) {
        logger.error('Failed compensating stock rollback after order failure', {
          failedRollbacks,
        });
      }
    }
    throw err;
  }
}

/**
 * Place an order for a customer.
 * Calculates authoritative totals on the server, prevents concurrent overselling
 * via atomic conditional stock checks ($gte), and uses transactions where supported
 * with compensating rollback on standalone MongoDB.
 */
async function placeOrder(customerId, rawItems) {
  const items = normalizeItems(rawItems);
  const useTransaction = supportsTransactions();

  if (useTransaction) {
    return reserveAndCreateOrderWithTransaction(customerId, items);
  }
  return reserveAndCreateOrderStandalone(customerId, items);
}

/**
 * List orders belonging strictly to the authenticated customer.
 */
async function listCustomerOrders(customerId, query) {
  const filter = { customer: customerId };
  if (query.status) {
    filter.status = query.status;
  }

  const page = query.page || 1;
  const limit = query.limit || 10;
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Order.find(filter).select('-__v').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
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
 * List all orders with optional status, customer, and date-range filters (admin).
 */
async function listAllOrders(query) {
  const filter = {};
  if (query.status) {
    filter.status = query.status;
  }
  if (query.customerId) {
    filter.customer = query.customerId;
  }
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) {
      filter.createdAt.$gte = query.from;
    }
    if (query.to) {
      filter.createdAt.$lte = query.to;
    }
  }

  const page = query.page || 1;
  const limit = query.limit || 10;
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Order.find(filter)
      .select('-__v')
      .populate('customer', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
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

async function cancelOrderWithTransaction(orderId) {
  const session = await mongoose.startSession();
  let updatedOrder = null;

  try {
    await session.withTransaction(async () => {
      const order = await Order.findOneAndUpdate(
        {
          _id: orderId,
          status: { $in: ['pending', 'confirmed'] },
          stockRestored: false,
        },
        {
          $set: {
            status: 'cancelled',
            stockRestored: true,
            cancelledAt: new Date(),
          },
        },
        { session, returnDocument: 'after' }
      );

      if (!order) {
        throw new AppError('Order cannot be cancelled or was already cancelled.', 400);
      }

      await Promise.all(
        order.items.map((item) =>
          Product.updateOne(
            { _id: item.product },
            { $inc: { stockQuantity: item.quantity } },
            { session }
          )
        )
      );

      updatedOrder = order;
    });
  } finally {
    await session.endSession();
  }

  if (!updatedOrder) {
    throw new AppError('Order cancellation failed.', 500);
  }

  return updatedOrder.toJSON();
}

async function cancelOrderStandalone(orderId, previousStatus) {
  const cancelledOrder = await Order.findOneAndUpdate(
    {
      _id: orderId,
      status: { $in: ['pending', 'confirmed'] },
      stockRestored: false,
    },
    {
      $set: {
        status: 'cancelled',
        stockRestored: true,
        cancelledAt: new Date(),
      },
    },
    { returnDocument: 'after' }
  );

  if (!cancelledOrder) {
    throw new AppError('Order cannot be cancelled or was already cancelled.', 400);
  }

  const results = await Promise.allSettled(
    cancelledOrder.items.map((item) =>
      Product.updateOne({ _id: item.product }, { $inc: { stockQuantity: item.quantity } })
    )
  );

  const restoredItems = [];
  let firstError = null;
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      restoredItems.push(cancelledOrder.items[index]);
    } else if (!firstError) {
      firstError = result.reason;
    }
  });

  if (firstError) {
    await Promise.all([
      ...restoredItems.map((item) =>
        Product.updateOne({ _id: item.product }, { $inc: { stockQuantity: -item.quantity } })
      ),
      Order.updateOne(
        { _id: orderId },
        { $set: { status: previousStatus, stockRestored: false, cancelledAt: null } }
      ),
    ]).catch((rollbackErr) => {
      logger.error('Failed compensating rollback after cancellation failure', {
        orderId,
        message: rollbackErr.message,
      });
    });
    throw firstError;
  }

  return cancelledOrder.toJSON();
}

/**
 * Update order status (admin).
 * On cancellation, restores product stock atomically at most once.
 */
async function updateOrderStatus(orderId, nextStatus) {
  const existing = await Order.findById(orderId).lean();
  if (!existing) {
    throw new AppError('Order not found.', 404);
  }

  if (existing.status === 'cancelled' && nextStatus === 'cancelled') {
    throw new AppError('Order is already cancelled. Stock was already restored.', 400);
  }

  if (existing.status === nextStatus) {
    throw new AppError(`Order is already in "${nextStatus}" status.`, 400);
  }

  const allowedNext = ALLOWED_STATUS_TRANSITIONS[existing.status] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw new AppError(
      `Cannot transition order from "${existing.status}" to "${nextStatus}".`,
      400
    );
  }

  if (nextStatus === 'cancelled') {
    const useTransaction = supportsTransactions();
    return useTransaction
      ? cancelOrderWithTransaction(orderId)
      : cancelOrderStandalone(orderId, existing.status);
  }

  const updated = await Order.findOneAndUpdate(
    { _id: orderId, status: existing.status },
    { $set: { status: nextStatus } },
    { returnDocument: 'after' }
  )
    .select('-__v')
    .lean();

  if (!updated) {
    throw new AppError('Order status changed concurrently. Please retry.', 409);
  }

  return updated;
}

module.exports = {
  placeOrder,
  listCustomerOrders,
  listAllOrders,
  updateOrderStatus,
};
