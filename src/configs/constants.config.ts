export const constants = {
  SALT_PASSWORD: 12,

  EMAIL_TOKEN_EXP_IN_PLAIN_TEXT: '30 minutos',

  PASSWORD_RESET_TOKEN_EXP_IN_PLAIN_TEXT: '30 minutos',
  PASSWORD_RESET_TOKEN_TTL_MS: 1000 * 60 * 30,

  APPLICATION_NAME: 'ShopixTurbo',

  MAIL_QUEUE: 'mail',
  SEND_VERIFICATION_EMAIL_JOB: 'send-verification-email',
  SEND_PASSWORD_RESET_EMAIL_JOB: 'send-password-reset-email',

  PRODUCTS_SYNC_QUEUE: 'products-sync',
  PRODUCTS_SYNC_JOB: 'products-sync-job',

  ONE_HOUR_IN_SECONDS: 3600,
  FIVE_MINUTES_IN_MILLISECONDS: 5 * 60 * 1000,

  PAGE_SIZE_PRODUCTS_SYNC: 50,
  SHOPEE_MAX_ITEM_ID_LIST: 50,
  MAX_NUMBER_PRODUCTS_ALLOWED_FOR_QUERY: 100,
  MAX_PRODUCTS_PAGE: 500,

  MAX_TIME_INTERVAL_ORDERS: 15,
  MAX_ORDER_INTERVAL_DAYS: 30,
  DAY_IN_SECONDS: 60 * 60 * 24,
  // Fuso usado para definir "hoje" (início do dia) nos filtros de período.
  APP_TIME_ZONE: 'America/Sao_Paulo',

  MAX_NUMBER_PRODUCTS_TO_UPDATE: 100,

  ORDER_LIST_MAX_PAGE_SIZE: 100,
  // Limite de páginas percorridas para totalizar um período (100 × 50 = 5.000 pedidos).
  MAX_ORDER_LIST_PAGES_FOR_TOTALS: 50,
  SHOPEE_MAX_ORDER_SN_LIST: 50,
  PRODUCT_RANKING_SIZE: 10,
};

export type Constants = typeof constants;
