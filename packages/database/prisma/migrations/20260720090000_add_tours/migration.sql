-- CreateTable
CREATE TABLE "tour_scrape_runs" (
    "id" SERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "scrape_scope" TEXT NOT NULL,
    "scraped_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source_updated_at" TIMESTAMP(3),
    "tour_count" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "error_message" TEXT,

    CONSTRAINT "tour_scrape_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tours" (
    "id" SERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "offer_type" TEXT,
    "destination_country" TEXT,
    "destination_region" TEXT,
    "destination_city" TEXT,
    "departure_city" TEXT,
    "departure_airport" TEXT,
    "departure_date" TIMESTAMP(3),
    "return_date" TIMESTAMP(3),
    "duration_days" INTEGER,
    "price" DECIMAL(10,2),
    "price_per_person" DECIMAL(10,2),
    "currency" VARCHAR(3),
    "meal_type" TEXT,
    "hotel_rating" DECIMAL(3,1),
    "transport_type" TEXT,
    "offer_url" TEXT NOT NULL,
    "image_url" TEXT,
    "scraped_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tours_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tour_scrape_runs_provider_scrape_scope_scraped_at_idx" ON "tour_scrape_runs"("provider", "scrape_scope", "scraped_at");

-- CreateIndex
CREATE INDEX "tours_destination_country_departure_date_idx" ON "tours"("destination_country", "departure_date");

-- CreateIndex
CREATE INDEX "tours_provider_price_idx" ON "tours"("provider", "price");

-- CreateIndex
CREATE UNIQUE INDEX "tours_provider_source_id_key" ON "tours"("provider", "source_id");
