// Runs in every test worker before any module import: point the app at the test database.
import '../../src/config/loadEnv.js';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.MQTT_ENABLED = 'false';
if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
