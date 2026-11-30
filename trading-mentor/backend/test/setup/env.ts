import { randomBytes } from 'crypto';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.THROTTLE_DISABLED = 'true';
process.env.ALLOW_REGISTRATION = 'true';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? '';
process.env.QDRANT_URL = process.env.TEST_QDRANT_URL ?? 'http://localhost:6333';
process.env.QDRANT_COLLECTION = `tm_test_${randomBytes(6).toString('hex')}`;
delete process.env.NEWS_RSS_FEEDS;
delete process.env.TELEGRAM_BOT_TOKEN;
