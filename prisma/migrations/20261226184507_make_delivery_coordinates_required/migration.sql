/*
  Warnings:

  - Made the column `deliveryLat` on table `Order` required. This step will fail if there are existing NULL values in that column.
  - Made the column `deliveryLng` on table `Order` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "Order" ALTER COLUMN "deliveryLat" SET NOT NULL,
ALTER COLUMN "deliveryLng" SET NOT NULL;
