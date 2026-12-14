const express = require('express');
const orderController = require('../controllers/order.controller');
const validate = require('../middleware/validate');
const { authenticateToken, requireRole } = require('../middleware/auth');
const {
  placeOrderSchema,
  listMyOrdersSchema,
  listAllOrdersSchema,
  updateOrderStatusSchema,
} = require('../validators/order.validator');

const router = express.Router();

router.use(authenticateToken);

router.post('/', requireRole('customer'), validate(placeOrderSchema), orderController.placeOrder);
router.get('/my', requireRole('customer'), validate(listMyOrdersSchema), orderController.getMyOrders);
router.get('/', requireRole('admin'), validate(listAllOrdersSchema), orderController.listAllOrders);
router.patch(
  '/:id/status',
  requireRole('admin'),
  validate(updateOrderStatusSchema),
  orderController.updateOrderStatus
);

module.exports = router;
