-- CreateEnum
CREATE TYPE "ProductItemStatus" AS ENUM ('NORMAL', 'UNLIST', 'BANNED', 'DELETED');

-- AlterTable
ALTER TABLE "products" ADD COLUMN "item_status" "ProductItemStatus" NOT NULL DEFAULT 'NORMAL';
