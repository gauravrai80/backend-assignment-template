const env = require("../config/env");

class MemoryCacheStore {
  constructor() {
    this.store = new Map();
  }

  async get(key) {
    const record = this.store.get(key);

    if (!record) {
      return null;
    }

    if (record.expiresAt < Date.now()) {
      this.store.delete(key);
      return null;
    }

    return record.value;
  }

  async set(key, value, ttlSeconds = env.cacheTtlSeconds) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async delete(key) {
    this.store.delete(key);
  }
}

class CacheService {
  constructor() {
    this.memoryStore = new MemoryCacheStore();
    this.redisClient = null;
    this.redisUnavailable = false;
    this.initializationPromise = null;
  }

  async get(key) {
    const redisClient = await this.getRedisClient();

    if (redisClient) {
      const value = await redisClient.get(key);
      return value ? JSON.parse(value) : null;
    }

    return this.memoryStore.get(key);
  }

  async set(key, value, ttlSeconds = env.cacheTtlSeconds) {
    const redisClient = await this.getRedisClient();

    if (redisClient) {
      await redisClient.set(key, JSON.stringify(value), {
        EX: ttlSeconds,
      });
      return;
    }

    await this.memoryStore.set(key, value, ttlSeconds);
  }

  async delete(key) {
    const redisClient = await this.getRedisClient();

    if (redisClient) {
      await redisClient.del(key);
      return;
    }

    await this.memoryStore.delete(key);
  }

  async getRedisClient() {
    if (!env.redisUrl || this.redisUnavailable) {
      return null;
    }

    if (this.redisClient?.isOpen) {
      return this.redisClient;
    }

    if (!this.initializationPromise) {
      this.initializationPromise = this.initializeRedis();
    }

    await this.initializationPromise;
    return this.redisClient?.isOpen ? this.redisClient : null;
  }

  async initializeRedis() {
    try {
      const { createClient } = require("redis");
      const client = createClient({ url: env.redisUrl });

      client.on("error", () => {
        this.redisUnavailable = true;
      });

      await client.connect();
      this.redisClient = client;
    } catch (error) {
      this.redisUnavailable = true;
      this.redisClient = null;
    }
  }
}

module.exports = new CacheService();
