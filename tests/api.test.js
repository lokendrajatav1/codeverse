process.env.NODE_ENV = 'test';
process.env.MONGO_URI =
  process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/codeverse_jest_test';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'jest_integration_test_secret_key_32_chars';

const request = require('supertest');
const mongoose = require('mongoose');
const createApp = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const { signToken } = require('../src/utils/jwt');
const { User } = require('../src/models/User');
const Product = require('../src/models/Product');
const { Order } = require('../src/models/Order');

const TEST_MONGO_URI = process.env.MONGO_URI;
const app = createApp();

async function createAndLoginAdmin() {
  await User.create({
    name: 'Test Admin',
    email: 'admin@test.local',
    password: 'Password@123',
    role: 'admin',
  });

  const loginRes = await request(app).post('/api/auth/login').send({
    email: 'admin@test.local',
    password: 'Password@123',
  });
  return loginRes.body.data.token;
}

async function registerCustomer(name, email, password = 'Password@123') {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password,
  });
  return {
    res,
    token: res.body?.data?.token,
    user: res.body?.data?.user,
  };
}

async function createProductAsAdmin(adminToken, overrides = {}) {
  const payload = {
    name: 'Default Product',
    description: 'Standard test item',
    price: 100,
    stockQuantity: 10,
    sku: `SKU-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    category: 'Electronics',
    isActive: true,
    ...overrides,
  };

  return request(app)
    .post('/api/products')
    .set('Authorization', `Bearer ${adminToken}`)
    .send(payload);
}

describe('Product & Order Management REST API', () => {
  beforeAll(async () => {
    await connectDB(TEST_MONGO_URI);
  });

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Product.deleteMany({}), Order.deleteMany({})]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDB();
  });

  describe('Security, Health & Error Handling', () => {
    test('GET /api/health returns connected database, Helmet headers, and handles 400/404 cleanly', async () => {
      const rootRes = await request(app).get('/');
      expect(rootRes.status).toBe(200);
      expect(rootRes.body.success).toBe(true);

      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.body.success).toBe(true);
      expect(res.body.data.database).toBe('connected');

      const malformedJson = await request(app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email":');
      expect(malformedJson.status).toBe(400);
      expect(malformedJson.body.success).toBe(false);

      const unknownRoute = await request(app).get('/api/unknown-endpoint');
      expect(unknownRoute.status).toBe(404);
      expect(unknownRoute.body.success).toBe(false);
    });
  });

  describe('Authentication & Role Protection', () => {
    test('validates registration/login input, hashes passwords with bcrypt, and enforces JWT /api/auth/me', async () => {
      const invalidReg = await request(app).post('/api/auth/register').send({
        name: '   ',
        email: 'not-an-email',
        password: '123',
      });
      expect(invalidReg.status).toBe(400);
      expect(invalidReg.body.success).toBe(false);
      expect(Array.isArray(invalidReg.body.details)).toBe(true);

      const { res: regRes, token, user } = await registerCustomer('Lokendra', 'lokendra@test.local');
      expect(regRes.status).toBe(201);
      expect(regRes.body.success).toBe(true);
      expect(user.role).toBe('customer');
      expect(user.password).toBeUndefined();
      expect(user.__v).toBeUndefined();
      expect(token).toBeTruthy();

      const savedUser = await User.findOne({ email: 'lokendra@test.local' }).select('+password');
      expect(savedUser.password).not.toBe('Password@123');
      expect(savedUser.password.startsWith('$2')).toBe(true);

      const dupRes = await request(app).post('/api/auth/register').send({
        name: 'Duplicate',
        email: 'LOKENDRA@test.local',
        password: 'Password@123',
      });
      expect(dupRes.status).toBe(409);

      const badLogin = await request(app).post('/api/auth/login').send({
        email: 'lokendra@test.local',
        password: 'WrongPassword',
      });
      expect(badLogin.status).toBe(401);

      const unknownLogin = await request(app).post('/api/auth/login').send({
        email: 'nobody@test.local',
        password: 'Password@123',
      });
      expect(unknownLogin.status).toBe(401);

      const loginRes = await request(app).post('/api/auth/login').send({
        email: 'lokendra@test.local',
        password: 'Password@123',
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.headers['ratelimit'] || loginRes.headers['ratelimit-limit']).toBeDefined();

      const unauthMe = await request(app).get('/api/auth/me');
      expect(unauthMe.status).toBe(401);

      const invalidTokenMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(invalidTokenMe.status).toBe(401);

      const expiredToken = signToken({ id: user._id, role: 'customer' }, { expiresIn: '-1s' });
      const expiredMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(expiredMe.status).toBe(401);

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.data.token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe('lokendra@test.local');
      expect(meRes.body.data.user.password).toBeUndefined();
      expect(meRes.body.data.user.__v).toBeUndefined();

      await User.deleteOne({ _id: user._id });
      const deletedUserMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.data.token}`);
      expect(deletedUserMe.status).toBe(401);
    });

    test('blocks privilege escalation and enforces strict admin vs customer access control', async () => {
      const escalateRes = await request(app).post('/api/auth/register').send({
        name: 'Hacker',
        email: 'hacker@test.local',
        password: 'Password@123',
        role: 'admin',
      });
      expect(escalateRes.status).toBe(400);

      const { token: customerToken } = await registerCustomer('Buyer', 'buyer@test.local');
      const adminToken = await createAndLoginAdmin();
      const fakeId = new mongoose.Types.ObjectId().toString();

      const adminMeRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminMeRes.status).toBe(200);
      expect(adminMeRes.body.data.user.role).toBe('admin');
      expect(adminMeRes.body.data.user.email).toBe('admin@test.local');
      expect(adminMeRes.body.data.user.password).toBeUndefined();

      expect((await request(app).post('/api/products').send({})).status).toBe(401);
      expect((await request(app).post('/api/orders').send({})).status).toBe(401);

      const custCreateProd = await createProductAsAdmin(customerToken, { sku: 'CUST-1' });
      expect(custCreateProd.status).toBe(403);

      const custPatchProd = await request(app)
        .patch(`/api/products/${fakeId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ price: 99 });
      expect(custPatchProd.status).toBe(403);

      const custDeleteProd = await request(app)
        .delete(`/api/products/${fakeId}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custDeleteProd.status).toBe(403);

      const custAllOrders = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custAllOrders.status).toBe(403);

      const custStatusPatch = await request(app)
        .patch(`/api/orders/${fakeId}/status`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ status: 'confirmed' });
      expect(custStatusPatch.status).toBe(403);

      const adminPlaceOrder = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ productId: fakeId, quantity: 1 }] });
      expect(adminPlaceOrder.status).toBe(403);

      const adminMyOrders = await request(app)
        .get('/api/orders/my')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminMyOrders.status).toBe(403);
    });
  });

  describe('Product Management, Validation & Filtering', () => {
    test('validates product payloads, enforces unique SKU, updates, and handles missing IDs', async () => {
      const adminToken = await createAndLoginAdmin();

      const negPrice = await createProductAsAdmin(adminToken, { price: -10, sku: 'BAD-1' });
      expect(negPrice.status).toBe(400);

      const negStock = await createProductAsAdmin(adminToken, { stockQuantity: -2, sku: 'BAD-2' });
      expect(negStock.status).toBe(400);

      const floatStock = await createProductAsAdmin(adminToken, { stockQuantity: 2.5, sku: 'BAD-3' });
      expect(floatStock.status).toBe(400);

      const emptyPrice = await createProductAsAdmin(adminToken, { price: '', sku: 'BAD-4' });
      expect(emptyPrice.status).toBe(400);

      const p1 = await createProductAsAdmin(adminToken, {
        name: 'Gaming Laptop',
        description: 'RTX GPU laptop',
        price: 1200,
        stockQuantity: 5,
        sku: 'LAP-100',
        category: 'Electronics',
      });
      expect(p1.status).toBe(201);
      expect(p1.body.data.product.__v).toBeUndefined();

      const dupSku = await createProductAsAdmin(adminToken, {
        name: 'Duplicate SKU Laptop',
        price: 900,
        stockQuantity: 2,
        sku: 'lap-100',
      });
      expect(dupSku.status).toBe(409);

      const p2 = await createProductAsAdmin(adminToken, {
        name: 'USB-C Hub',
        description: '7-in-1 adapter',
        price: 35,
        stockQuantity: 15,
        sku: 'HUB-200',
        category: 'Electronics',
      });
      expect(p2.status).toBe(201);

      const p1Id = p1.body.data.product._id;
      const emptyUpdate = await request(app)
        .patch(`/api/products/${p1Id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(emptyUpdate.status).toBe(400);

      const updateRes = await request(app)
        .patch(`/api/products/${p1Id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ price: 1099.99, stockQuantity: 7 });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.product.price).toBe(1099.99);
      expect(updateRes.body.data.product.stockQuantity).toBe(7);

      const updateDupSku = await request(app)
        .patch(`/api/products/${p1Id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sku: 'HUB-200' });
      expect(updateDupSku.status).toBe(409);

      const missingId = new mongoose.Types.ObjectId().toString();
      expect((await request(app).get(`/api/products/${missingId}`)).status).toBe(404);
      expect((await request(app).get('/api/products/not-an-object-id')).status).toBe(400);
    });

    test('supports pagination, keyword search, category/price filters, price sorting, and soft deactivation', async () => {
      const adminToken = await createAndLoginAdmin();

      const p1 = await createProductAsAdmin(adminToken, {
        name: 'Pro Keyboard',
        description: 'Mechanical tactile switches',
        price: 120,
        stockQuantity: 10,
        sku: 'KEY-100',
        category: 'Electronics',
      });
      await createProductAsAdmin(adminToken, {
        name: 'USB-C Cable',
        description: 'Braided 2m cable',
        price: 15,
        stockQuantity: 50,
        sku: 'CAB-200',
        category: 'Electronics',
      });
      await createProductAsAdmin(adminToken, {
        name: '4K Monitor',
        description: 'IPS display panel',
        price: 400,
        stockQuantity: 4,
        sku: 'MON-300',
        category: 'Electronics',
      });
      await createProductAsAdmin(adminToken, {
        name: 'Ceramic Mug',
        description: 'Matte coffee cup',
        price: 25,
        stockQuantity: 20,
        sku: 'MUG-400',
        category: 'Home',
      });

      const ascPage1 = await request(app).get(
        '/api/products?category=electronics&sort=price_asc&page=1&limit=2'
      );
      expect(ascPage1.status).toBe(200);
      expect(ascPage1.body.data.products.map((p) => p.sku)).toEqual(['CAB-200', 'KEY-100']);
      expect(ascPage1.body.meta.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });

      const ascPage2 = await request(app).get(
        '/api/products?category=electronics&sort=price_asc&page=2&limit=2'
      );
      expect(ascPage2.status).toBe(200);
      expect(ascPage2.body.data.products.map((p) => p.sku)).toEqual(['MON-300']);

      const descRange = await request(app).get(
        '/api/products?minPrice=20&maxPrice=200&sort=price_desc'
      );
      expect(descRange.status).toBe(200);
      expect(descRange.body.data.products.map((p) => p.sku)).toEqual(['KEY-100', 'MUG-400']);

      const searchByDesc = await request(app).get('/api/products?search=tactile');
      expect(searchByDesc.status).toBe(200);
      expect(searchByDesc.body.data.products).toHaveLength(1);
      expect(searchByDesc.body.data.products[0].sku).toBe('KEY-100');

      const badRangeRes = await request(app).get('/api/products?minPrice=500&maxPrice=100');
      expect(badRangeRes.status).toBe(400);

      expect((await request(app).get('/api/products?minPrice=')).status).toBe(400);
      expect((await request(app).get('/api/products?maxPrice=abc')).status).toBe(400);
      expect((await request(app).get('/api/products?page=0')).status).toBe(400);
      expect((await request(app).get('/api/products?limit=200')).status).toBe(400);
      expect((await request(app).get('/api/products?page=1&page=2')).status).toBe(400);

      const p1Id = p1.body.data.product._id;
      const delRes = await request(app)
        .delete(`/api/products/${p1Id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.data.product.isActive).toBe(false);

      expect((await request(app).get(`/api/products/${p1Id}`)).status).toBe(404);

      const publicAfterDelete = await request(app).get('/api/products');
      expect(publicAfterDelete.body.data.products).toHaveLength(3);

      const adminGetDeactivated = await request(app)
        .get(`/api/products/${p1Id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminGetDeactivated.status).toBe(200);
      expect(adminGetDeactivated.body.data.product.isActive).toBe(false);

      const adminListAll = await request(app)
        .get('/api/products?includeInactive=true')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminListAll.status).toBe(200);
      expect(adminListAll.body.data.products).toHaveLength(4);

      const adminOnlyInactive = await request(app)
        .get('/api/products?isActive=false')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminOnlyInactive.status).toBe(200);
      expect(adminOnlyInactive.body.data.products).toHaveLength(1);
      expect(adminOnlyInactive.body.data.products[0]._id).toBe(p1Id);

      const { token: custViewerToken } = await registerCustomer('Viewer', 'viewer@test.local');
      const custTryInactive = await request(app)
        .get('/api/products?includeInactive=true&isActive=false')
        .set('Authorization', `Bearer ${custViewerToken}`);
      expect(custTryInactive.status).toBe(200);
      expect(custTryInactive.body.data.products).toHaveLength(3);
      expect(custTryInactive.body.data.products.every((p) => p.isActive === true)).toBe(true);
    });
  });

  describe('Orders, Inventory Atomicity & Lifecycle Rules', () => {
    test('calculates totals on server, merges duplicate product lines, rejects client total tampering, and isolates customer orders', async () => {
      const adminToken = await createAndLoginAdmin();
      const { token: cust1Token, user: cust1 } = await registerCustomer('Cust One', 'cust1@test.local');
      const { token: cust2Token } = await registerCustomer('Cust Two', 'cust2@test.local');

      const p1 = await createProductAsAdmin(adminToken, {
        name: 'Keyboard',
        price: 100,
        stockQuantity: 10,
        sku: 'KEY-1',
      });
      const p2 = await createProductAsAdmin(adminToken, {
        name: 'Mouse',
        price: 25.5,
        stockQuantity: 8,
        sku: 'MOU-1',
      });

      const prod1Id = p1.body.data.product._id;
      const prod2Id = p2.body.data.product._id;

      const tamperedOrder = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${cust1Token}`)
        .send({
          items: [{ productId: prod1Id, quantity: 2 }],
          grandTotal: 0.01,
        });
      expect(tamperedOrder.status).toBe(400);
      expect((await Product.findById(prod1Id)).stockQuantity).toBe(10);

      const tamperedItemPrice = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${cust1Token}`)
        .send({
          items: [{ productId: prod1Id, quantity: 2, unitPrice: 0.01 }],
        });
      expect(tamperedItemPrice.status).toBe(400);

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${cust1Token}`)
        .send({
          items: [
            { productId: prod1Id, quantity: 1 },
            { productId: prod1Id, quantity: 1 },
            { productId: prod2Id, quantity: 3 },
          ],
        });

      expect(orderRes.status).toBe(201);
      expect(orderRes.body.data.order.items).toHaveLength(2);
      expect(orderRes.body.data.order.grandTotal).toBe(276.5);
      expect(orderRes.body.data.order.status).toBe('pending');
      expect((await Product.findById(prod1Id)).stockQuantity).toBe(8);
      expect((await Product.findById(prod2Id)).stockQuantity).toBe(5);

      const cust1Orders = await request(app)
        .get('/api/orders/my')
        .set('Authorization', `Bearer ${cust1Token}`);
      expect(cust1Orders.status).toBe(200);
      expect(cust1Orders.body.data.orders).toHaveLength(1);

      const cust2Orders = await request(app)
        .get('/api/orders/my')
        .set('Authorization', `Bearer ${cust2Token}`);
      expect(cust2Orders.status).toBe(200);
      expect(cust2Orders.body.data.orders).toHaveLength(0);

      const today = new Date().toISOString().slice(0, 10);
      const adminOrders = await request(app)
        .get(`/api/orders?status=pending&customerId=${cust1._id}&from=${today}&to=${today}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminOrders.status).toBe(200);
      expect(adminOrders.body.data.orders).toHaveLength(1);
    });

    test('validates invalid order inputs, prevents partial stock reduction, and prevents concurrent overselling', async () => {
      const { token: cust1Token } = await registerCustomer('Buyer 1', 'b1@test.local');
      const { token: cust2Token } = await registerCustomer('Buyer 2', 'b2@test.local');

      const p1 = await Product.create({
        name: 'Item A',
        price: 50,
        stockQuantity: 5,
        sku: 'ITM-A',
        category: 'General',
      });
      const p2 = await Product.create({
        name: 'Item B (Last One)',
        price: 80,
        stockQuantity: 1,
        sku: 'ITM-B',
        category: 'General',
      });

      expect(
        (
          await request(app)
            .post('/api/orders')
            .set('Authorization', `Bearer ${cust1Token}`)
            .send({ items: [] })
        ).status
      ).toBe(400);

      expect(
        (
          await request(app)
            .post('/api/orders')
            .set('Authorization', `Bearer ${cust1Token}`)
            .send({ items: [{ productId: p1._id.toString(), quantity: 0 }] })
        ).status
      ).toBe(400);

      expect(
        (
          await request(app)
            .post('/api/orders')
            .set('Authorization', `Bearer ${cust1Token}`)
            .send({
              items: [{ productId: new mongoose.Types.ObjectId().toString(), quantity: 1 }],
            })
        ).status
      ).toBe(404);

      const failedOrder = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${cust1Token}`)
        .send({
          items: [
            { productId: p1._id.toString(), quantity: 2 },
            { productId: p2._id.toString(), quantity: 3 },
          ],
        });
      expect(failedOrder.status).toBe(400);
      expect((await Product.findById(p1._id)).stockQuantity).toBe(5);
      expect((await Product.findById(p2._id)).stockQuantity).toBe(1);

      const [r1, r2, r3, r4] = await Promise.all([
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${cust1Token}`)
          .send({ items: [{ productId: p2._id.toString(), quantity: 1 }] }),
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${cust2Token}`)
          .send({ items: [{ productId: p2._id.toString(), quantity: 1 }] }),
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${cust1Token}`)
          .send({ items: [{ productId: p2._id.toString(), quantity: 1 }] }),
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${cust2Token}`)
          .send({ items: [{ productId: p2._id.toString(), quantity: 1 }] }),
      ]);

      const statuses = [r1.status, r2.status, r3.status, r4.status];
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 400)).toHaveLength(3);
      expect((await Product.findById(p2._id)).stockQuantity).toBe(0);
    });

    test('restores stock exactly once on cancellation and rejects repeated or invalid status transitions', async () => {
      const adminToken = await createAndLoginAdmin();
      const { token: custToken } = await registerCustomer('Cancel Buyer', 'cancel@test.local');

      const product = await Product.create({
        name: 'Monitor',
        price: 300,
        stockQuantity: 5,
        sku: 'MON-1',
        category: 'Electronics',
      });

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ items: [{ productId: product._id.toString(), quantity: 2 }] });

      expect(orderRes.status).toBe(201);
      const orderId = orderRes.body.data.order._id;
      expect((await Product.findById(product._id)).stockQuantity).toBe(3);

      const confirmRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'confirmed' });
      expect(confirmRes.status).toBe(200);

      const sameStatusRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'confirmed' });
      expect(sameStatusRes.status).toBe(400);

      const invalidStatusRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'delivered' });
      expect(invalidStatusRes.status).toBe(400);

      const [cancel1, cancel2, cancel3] = await Promise.all([
        request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'cancelled' }),
        request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'cancelled' }),
        request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'cancelled' }),
      ]);

      const cancelStatuses = [cancel1.status, cancel2.status, cancel3.status];
      expect(cancelStatuses.filter((s) => s === 200)).toHaveLength(1);
      expect(cancelStatuses.filter((s) => s === 400)).toHaveLength(2);
      expect((await Product.findById(product._id)).stockQuantity).toBe(5);

      const repeatCancel = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'cancelled' });
      expect(repeatCancel.status).toBe(400);
      expect((await Product.findById(product._id)).stockQuantity).toBe(5);

      const reconfirmCancelled = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'confirmed' });
      expect(reconfirmCancelled.status).toBe(400);

      const missingOrderPatch = await request(app)
        .patch(`/api/orders/${new mongoose.Types.ObjectId().toString()}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'confirmed' });
      expect(missingOrderPatch.status).toBe(404);

      const badDateRange = await request(app)
        .get('/api/orders?from=2026-12-20&to=2026-12-10')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(badDateRange.status).toBe(400);

      const badCalendarDate = await request(app)
        .get('/api/orders?from=2026-02-31')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(badCalendarDate.status).toBe(400);

      const emptyFromDate = await request(app)
        .get('/api/orders?from=')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(emptyFromDate.status).toBe(400);

      const invalidOrderPage = await request(app)
        .get('/api/orders?page=abc')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(invalidOrderPage.status).toBe(400);
    });

    test('rejects ordering inactive products and prevents cancelling shipped orders', async () => {
      const adminToken = await createAndLoginAdmin();
      const { token: custToken } = await registerCustomer('Ship Buyer', 'ship@test.local');

      const activeProd = await Product.create({
        name: 'Webcam',
        price: 75,
        stockQuantity: 4,
        sku: 'CAM-1',
        category: 'Electronics',
        isActive: true,
      });
      const inactiveProd = await Product.create({
        name: 'Discontinued Stand',
        price: 30,
        stockQuantity: 10,
        sku: 'STD-0',
        category: 'Accessories',
        isActive: false,
      });

      const inactiveOrder = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ items: [{ productId: inactiveProd._id.toString(), quantity: 1 }] });
      expect(inactiveOrder.status).toBe(400);
      expect((await Product.findById(inactiveProd._id)).stockQuantity).toBe(10);

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ items: [{ productId: activeProd._id.toString(), quantity: 1 }] });
      expect(orderRes.status).toBe(201);
      const orderId = orderRes.body.data.order._id;

      const shipRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'shipped' });
      expect(shipRes.status).toBe(200);
      expect(shipRes.body.data.order.status).toBe('shipped');

      const cancelShipped = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'cancelled' });
      expect(cancelShipped.status).toBe(400);
      expect((await Product.findById(activeProd._id)).stockQuantity).toBe(3);
    });
  });
});
