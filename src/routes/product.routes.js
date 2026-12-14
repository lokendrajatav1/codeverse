const express = require('express');
const productController = require('../controllers/product.controller');
const validate = require('../middleware/validate');
const { authenticateToken, optionalAuth, requireRole } = require('../middleware/auth');
const {
  createProductSchema,
  updateProductSchema,
  productIdParamSchema,
  listProductsSchema,
} = require('../validators/product.validator');

const router = express.Router();

router.post(
  '/',
  authenticateToken,
  requireRole('admin'),
  validate(createProductSchema),
  productController.createProduct
);
router.get('/', optionalAuth, validate(listProductsSchema), productController.listProducts);
router.get('/:id', optionalAuth, validate(productIdParamSchema), productController.getProductById);
router.patch(
  '/:id',
  authenticateToken,
  requireRole('admin'),
  validate(updateProductSchema),
  productController.updateProduct
);
router.delete(
  '/:id',
  authenticateToken,
  requireRole('admin'),
  validate(productIdParamSchema),
  productController.deactivateProduct
);

module.exports = router;
