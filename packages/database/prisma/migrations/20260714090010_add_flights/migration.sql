-- CreateEnum
CREATE TYPE "FlightDirection" AS ENUM ('DEPARTURE', 'ARRIVAL');

-- CreateTable
CREATE TABLE "flight_scrape_runs" (
    "id" SERIAL NOT NULL,
    "source_airport" VARCHAR(3) NOT NULL,
    "direction" "FlightDirection" NOT NULL,
    "scraped_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source_updated_at" TIMESTAMP(3),
    "flight_count" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "error_message" TEXT,

    CONSTRAINT "flight_scrape_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flights" (
    "id" SERIAL NOT NULL,
    "source_id" INTEGER NOT NULL,
    "source_flight_id" INTEGER NOT NULL,
    "source_airport" VARCHAR(3) NOT NULL,
    "direction" "FlightDirection" NOT NULL,
    "flight_no" TEXT NOT NULL,
    "scheduled_datetime" TIMESTAMP(3) NOT NULL,
    "scheduled_date" TEXT NOT NULL,
    "scheduled_time" TEXT NOT NULL,
    "expected_datetime" TIMESTAMP(3),
    "airline" TEXT,
    "airline_icao" TEXT,
    "delayed" BOOLEAN NOT NULL DEFAULT false,
    "delay" TEXT,
    "terminal" TEXT,
    "check_in_no" TEXT,
    "gate_id" INTEGER,
    "destination" TEXT,
    "destination_iata" VARCHAR(3),
    "origin" TEXT,
    "origin_iata" VARCHAR(3),
    "is_cancelled" BOOLEAN NOT NULL DEFAULT false,
    "status_pl" TEXT,
    "status_en" TEXT,
    "scraped_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "flights_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "flight_scrape_runs_source_airport_direction_scraped_at_idx" ON "flight_scrape_runs"("source_airport", "direction", "scraped_at");

-- CreateIndex
CREATE UNIQUE INDEX "flights_source_id_key" ON "flights"("source_id");

-- CreateIndex
CREATE INDEX "flights_source_airport_direction_scheduled_datetime_idx" ON "flights"("source_airport", "direction", "scheduled_datetime");

-- CreateIndex
CREATE INDEX "flights_destination_iata_idx" ON "flights"("destination_iata");

-- CreateIndex
CREATE INDEX "flights_flight_no_idx" ON "flights"("flight_no");
