-- AlterTable
ALTER TABLE "flight_scrape_runs" ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'krk-airport';

-- DropIndex
DROP INDEX "flight_scrape_runs_source_airport_direction_scraped_at_idx";

-- CreateIndex
CREATE INDEX "flight_scrape_runs_provider_source_airport_direction_scraped_at_idx" ON "flight_scrape_runs"("provider", "source_airport", "direction", "scraped_at");

-- AlterTable
ALTER TABLE "flights" ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'krk-airport';
ALTER TABLE "flights" ADD COLUMN "price" DECIMAL(10,2);
ALTER TABLE "flights" ADD COLUMN "currency" VARCHAR(3);

-- DropIndex
DROP INDEX "flights_source_id_key";

-- CreateIndex
CREATE UNIQUE INDEX "flights_provider_source_id_key" ON "flights"("provider", "source_id");
