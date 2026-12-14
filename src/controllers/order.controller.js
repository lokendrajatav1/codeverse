const orderService = require('../services/order.service');
const { sendSuccess } = require('../utils/apiResponse');

async function placeOrder(req, res) {
  const order = await orderService.placeOrder(req.user._id, req.validated.body.items);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Order placed successfully',
    data: { order },
  });
}

async function getMyOrders(req, res) {
  const result = await orderService.listCustomerOrders(req.user._id, req.validated.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Orders fetched successfully',
    data: { orders: result.items },
    meta: { pagination: result.pagination },
  });
}

async function listAllOrders(req, res) {
  const result = await orderService.listAllOrders(req.validated.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'All orders fetched successfully',
    data: { orders: result.items },
    meta: { pagination: result.pagination },
  });
}

async function updateOrderStatus(req, res) {
  const order = await orderService.updateOrderStatus(
    req.validated.params.id,
    req.validated.body.status
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Order status updated successfully',
    data: { order },
  });
}

module.exports = {
  placeOrder,
  getMyOrders,
  listAllOrders,
  updateOrderStatus,
};
