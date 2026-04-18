const dotenv = require("dotenv");

dotenv.config();

function getJwtSecret() {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }

  if (process.env.NODE_ENV === "test") {
    return "test-secret";
  }

  throw new Error("JWT_SECRET environment variable is required.");
}

module.exports = {
  cacheTtlSeconds: Number(process.env.CACHE_TTL_SECONDS) || 300,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
  jwtSecret: getJwtSecret(),
  mongoUri:
    process.env.MONGODB_URI ||
    "mongodb://127.0.0.1:27017/waygood-evaluation",
  port: Number(process.env.PORT) || 4000,
  redisUrl: process.env.REDIS_URL || "",
};
