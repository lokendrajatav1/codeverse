const productService = require('../services/product.service');
const { sendSuccess } = require('../utils/apiResponse');

async function createProduct(req, res) {
  const product = await productService.createProduct(req.validated.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Product created successfully',
    data: { product },
  });
}

async function listProducts(req, res) {
  const result = await productService.listProducts(req.validated.query, req.user);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Products fetched successfully',
    data: { products: result.items },
    meta: { pagination: result.pagination },
  });
}

async function getProductById(req, res) {
  const product = await productService.getProductById(req.validated.params.id, req.user);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Product fetched successfully',
    data: { product },
  });
}

async function updateProduct(req, res) {
  const product = await productService.updateProduct(
    req.validated.params.id,
    req.validated.body
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Product updated successfully',
    data: { product },
  });
}

async function deactivateProduct(req, res) {
  const product = await productService.deactivateProduct(req.validated.params.id);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Product deactivated successfully',
    data: { product },
  });
}

module.exports = {
  createProduct,
  listProducts,
  getProductById,
  updateProduct,
  deactivateProduct,
};
