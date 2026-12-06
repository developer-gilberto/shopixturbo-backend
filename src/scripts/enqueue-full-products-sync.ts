import { NestFactory } from '@nestjs/core';
import { AppModule } from 'src/app.module';
import { ProductsSyncProducer } from 'src/modules/products-sync/products-sync.producer';
import { ProductsSyncControlRepository } from 'src/modules/products-sync/products-sync-control.repository';

async function enqueueFullSyncForAllShops() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn', 'log'] });

  try {
    const controls = await app.get(ProductsSyncControlRepository).findAllShopeeForSync();
    const producer = app.get(ProductsSyncProducer);

    for (const control of controls) {
      await producer.enqueueFullSync(control.shop.user_id, control.shop_id);
    }

    console.log(`Sincronização completa enfileirada para ${controls.length} loja(s).`);
  } finally {
    await app.close();
  }
}

enqueueFullSyncForAllShops().catch((err) => {
  console.error(err);
  process.exit(1);
});
