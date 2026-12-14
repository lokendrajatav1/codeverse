const env = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const { User } = require('../src/models/User');
const Product = require('../src/models/Product');
const logger = require('../src/utils/logger');

function resolveSeedUser(prefix, defaults, role) {
  const email = process.env[`${prefix}_EMAIL`]?.trim();
  const password = process.env[`${prefix}_PASSWORD`];
  const name = process.env[`${prefix}_NAME`]?.trim();

  if (env.nodeEnv === 'production' && (!email || !password)) {
    throw new Error(`${prefix}_EMAIL and ${prefix}_PASSWORD are required when NODE_ENV=production.`);
  }

  return {
    name: name || defaults.name,
    email: email || defaults.email,
    password: password || defaults.password,
    role,
  };
}

const DEFAULT_ADMIN = resolveSeedUser(
  'SEED_ADMIN',
  { name: 'Store Admin', email: 'admin@store.local', password: 'Admin@1234' },
  'admin'
);

const DEFAULT_CUSTOMER = resolveSeedUser(
  'SEED_CUSTOMER',
  { name: 'Demo Customer', email: 'customer@store.local', password: 'Customer@1234' },
  'customer'
);

const SAMPLE_PRODUCTS = [
  {
    name: 'Wireless Mechanical Keyboard',
    description: 'Compact 75% hot-swappable mechanical keyboard with USB-C and Bluetooth.',
    price: 89.99,
    stockQuantity: 25,
    sku: 'KEY-MECH-001',
    category: 'Electronics',
    isActive: true,
  },
  {
    name: 'Ergonomic Wireless Mouse',
    description: 'Rechargeable precision optical mouse with adjustable DPI.',
    price: 49.5,
    stockQuantity: 40,
    sku: 'MOU-ERGO-002',
    category: 'Electronics',
    isActive: true,
  },
  {
    name: 'Minimalist Ceramic Coffee Mug',
    description: '350ml matte finish insulated ceramic mug.',
    price: 18.0,
    stockQuantity: 60,
    sku: 'HOM-MUG-003',
    category: 'Home',
    isActive: true,
  },
];

async function upsertUser(userData) {
  const normalizedEmail = userData.email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    return { created: false, email: existing.email, role: existing.role };
  }
  await User.create({ ...userData, email: normalizedEmail });
  return { created: true, email: normalizedEmail, role: userData.role };
}

async function seed() {
  await connectDB(env.mongoUri);
  try {
    const adminResult = await upsertUser(DEFAULT_ADMIN);
    const customerResult = await upsertUser(DEFAULT_CUSTOMER);

    let productsCreated = 0;
    for (const item of SAMPLE_PRODUCTS) {
      const normalizedSku = item.sku.trim().toUpperCase();
      const exists = await Product.findOne({ sku: normalizedSku }).lean();
      if (!exists) {
        await Product.create({ ...item, sku: normalizedSku });
        productsCreated += 1;
      }
    }

    logger.info('Database seed completed', {
      admin: adminResult,
      customer: customerResult,
      productsCreated,
    });
  } finally {
    await disconnectDB();
  }
}

seed().catch((err) => {
  logger.error('Seed failed', { message: err.message });
  process.exit(1);
});
