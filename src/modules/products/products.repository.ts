import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/database/prisma.service';
import { Prisma } from 'src/generated/prisma/client';
import { MarketplaceType } from 'src/generated/prisma/enums';
import { GetProductFullDTO } from './products.dto';
import { ItemStatus } from './products.enum';
import { CreateProductInput } from './products.type';

@Injectable()
export class ProductsRepository {
  constructor(private readonly prismaClient: PrismaService) {}

  async upsertChunkProducts(
    shopId: string,
    products: CreateProductInput[],
  ): Promise<{ id: string; external_id: string; wasInserted: boolean }[]> {
    if (products.length === 0) return [];

    const rows = products.map(
      (product) =>
        Prisma.sql`(
        ${crypto.randomUUID()},
        ${product.marketplace},
        ${product.category_id},
        ${product.name},
        ${product.sku},
        ${product.image_url},
        ${product.stock},
        ${product.sale_price_cents},
        ${product.external_id},
        ${product.external_created_at},
        ${product.external_updated_at},
        ${product.shop_id},
        ${product.item_status ?? ItemStatus.NORMAL}::"ProductItemStatus",
        NOW(),
        NOW()
      )`,
    );

    const sql = Prisma.sql`
      INSERT INTO products (
        id, marketplace, category_id, name, sku, image_url,
        stock, sale_price_cents, external_id, external_created_at,
        external_updated_at, shop_id, item_status, updated_at, created_at
      )
      VALUES ${Prisma.join(rows)}
      ON CONFLICT (external_id, marketplace, shop_id)
      DO UPDATE SET
        category_id         = EXCLUDED.category_id,
        name                = EXCLUDED.name,
        sku                 = EXCLUDED.sku,
        image_url           = EXCLUDED.image_url,
        stock               = EXCLUDED.stock,
        sale_price_cents    = EXCLUDED.sale_price_cents,
        item_status         = EXCLUDED.item_status,
        external_updated_at = EXCLUDED.external_updated_at,
        updated_at          = NOW()
      WHERE
        products.shop_id             = ${shopId}
        AND products.external_updated_at < EXCLUDED.external_updated_at
      RETURNING
        id,
        external_id,
        (xmax = 0) AS "wasInserted"
    `;

    return this.prismaClient.$queryRaw<{ id: string; external_id: string; wasInserted: boolean }[]>(sql);
  }

  async upsert(shopId: string, product: CreateProductInput, updatedAt: Date) {
    return this.prismaClient.product.upsert({
      where: {
        external_id_marketplace_shop_id: {
          external_id: product.external_id!,
          marketplace: MarketplaceType.SHOPEE,
          shop_id: shopId,
        },
      },
      update: {
        name: product.name,
        sku: product.sku,
        image_url: product.image_url,
        stock: product.stock,
        sale_price_cents: product.sale_price_cents,
        cost_price_cents: product.cost_price_cents,
        government_taxes: product.government_taxes,
        external_updated_at: updatedAt,
      },
      create: {
        marketplace: MarketplaceType.SHOPEE,
        category_id: product.category_id,
        name: product.name,
        sku: product.sku,
        image_url: product.image_url,
        stock: product.stock,
        sale_price_cents: product.sale_price_cents,
        cost_price_cents: product.cost_price_cents,
        government_taxes: product.government_taxes,
        external_id: product.external_id,
        external_created_at: product.external_created_at,
        external_updated_at: updatedAt,
        shop_id: shopId,
      },
    });
  }

  async getProductsFull(shopId: string, pagination: GetProductFullDTO) {
    const [products, totalProducts] = await Promise.all([
      this.prismaClient.product.findMany({
        skip: pagination.offset,
        take: pagination.page_size,
        orderBy: { updated_at: 'desc' },
        where: { shop_id: shopId },
      }),

      this.prismaClient.product.count({ where: { shop_id: shopId } }),
    ]);

    const nextOffset = pagination.offset + pagination.page_size;
    const hasNextPage = nextOffset < totalProducts;

    return {
      pagination: {
        next_offset: hasNextPage ? nextOffset : null,
        has_next_page: hasNextPage,
        total_products: totalProducts,
      },
      products,
    };
  }

  async updateCostAndTaxes(
    shopId: string,
    products: Array<{
      id: string;
      cost_price_cents: number;
      government_taxes: number;
    }>,
  ) {
    const operations = products.map((product) =>
      this.prismaClient.product.updateMany({
        where: {
          external_id: product.id,
          shop_id: shopId,
          deleted_at: null,
        },
        data: {
          ...(product.cost_price_cents !== undefined && {
            cost_price_cents: product.cost_price_cents,
          }),
          ...(product.government_taxes !== undefined && {
            government_taxes: product.government_taxes,
          }),
        },
      }),
    );

    return this.prismaClient.$transaction(operations);
  }

  async getEspecificProductsByIds(shopId: string, productsIds: string[]) {
    return this.prismaClient.product.findMany({
      where: { shop_id: shopId, external_id: { in: productsIds } },
      orderBy: { updated_at: 'desc' },
    });
  }

  async getSpecificProductById(shopId: string, productId: string) {
    return this.prismaClient.product.findFirst({
      where: {
        shop_id: shopId,
        OR: [{ id: productId }, { external_id: productId }],
      },
    });
  }
}
