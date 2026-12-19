export default () => ({
  port: parseInt(process.env.PORT || '3000', 10),
  environment: process.env.NODE_ENV || 'development',
  database: {
    uri: process.env.MONGODB_URI || 'mongodb://localhost:3979/clozzet',
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'your-secret-key',
    expiresIn: process.env.JWT_EXPIRATION || '7d',
    refreshSecret: process.env.JWT_REFRESH_SECRET || 'your-refresh-secret-key',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRATION || '30d',
  },
  email: {
    host: process.env.EMAIL_HOST,
    port: parseInt(process.env.EMAIL_PORT || '587', 10),
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  upload: {
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE || '5242880', 10), // 5MB
    path: process.env.UPLOAD_PATH || './uploads',
  },
  shopJwt: {
    secret: process.env.SHOP_JWT_SECRET || 'shop-secret-key',
    expiresIn: '15m',
    refreshSecret: process.env.SHOP_JWT_REFRESH_SECRET || 'shop-refresh-secret-key',
    refreshExpiresIn: '30d',
  },
  google: {
    shopClientId: process.env.GOOGLE_SHOP_CLIENT_ID || '',
  },
  apple: {
    serviceId: process.env.APPLE_SERVICE_ID || '',
    teamId: process.env.APPLE_TEAM_ID || '',
    keyId: process.env.APPLE_KEY_ID || '',
    privateKey: process.env.APPLE_PRIVATE_KEY || '',
  },
  shopNotifications: {
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  },
});
