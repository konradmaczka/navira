-- CreateTable
CREATE TABLE "countries" (
    "id" INTEGER NOT NULL,
    "code" VARCHAR(2) NOT NULL,
    "name" TEXT NOT NULL,
    "continent" VARCHAR(2) NOT NULL,
    "wikipedia_link" TEXT,
    "keywords" TEXT,

    CONSTRAINT "countries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regions" (
    "id" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "local_code" TEXT,
    "name" TEXT NOT NULL,
    "continent" VARCHAR(2) NOT NULL,
    "iso_country" VARCHAR(2) NOT NULL,
    "wikipedia_link" TEXT,
    "keywords" TEXT,

    CONSTRAINT "regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "airports" (
    "id" INTEGER NOT NULL,
    "ident" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "latitude_deg" DECIMAL(10,7),
    "longitude_deg" DECIMAL(10,7),
    "elevation_ft" INTEGER,
    "continent" VARCHAR(2),
    "iso_country" VARCHAR(2) NOT NULL,
    "iso_region" TEXT,
    "municipality" TEXT,
    "scheduled_service" TEXT NOT NULL,
    "icao_code" TEXT,
    "iata_code" VARCHAR(3),
    "gps_code" TEXT,
    "local_code" TEXT,
    "home_link" TEXT,
    "wikipedia_link" TEXT,
    "keywords" TEXT,

    CONSTRAINT "airports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "airport_frequencies" (
    "id" INTEGER NOT NULL,
    "airport_ref" INTEGER NOT NULL,
    "airport_ident" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT,
    "frequency_mhz" DECIMAL(6,3),

    CONSTRAINT "airport_frequencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "runways" (
    "id" INTEGER NOT NULL,
    "airport_ref" INTEGER NOT NULL,
    "airport_ident" TEXT NOT NULL,
    "length_ft" INTEGER,
    "width_ft" INTEGER,
    "surface" TEXT,
    "lighted" INTEGER NOT NULL,
    "closed" INTEGER NOT NULL,
    "le_ident" TEXT,
    "le_latitude_deg" DECIMAL(10,7),
    "le_longitude_deg" DECIMAL(10,7),
    "le_elevation_ft" INTEGER,
    "le_heading_degT" DECIMAL(5,2),
    "le_displaced_threshold_ft" INTEGER,
    "he_ident" TEXT,
    "he_latitude_deg" DECIMAL(10,7),
    "he_longitude_deg" DECIMAL(10,7),
    "he_elevation_ft" INTEGER,
    "he_heading_degT" DECIMAL(5,2),
    "he_displaced_threshold_ft" INTEGER,

    CONSTRAINT "runways_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "airport_comments" (
    "id" INTEGER NOT NULL,
    "thread_ref" INTEGER,
    "airport_ref" INTEGER NOT NULL,
    "airport_ident" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "member_nickname" TEXT,
    "subject" TEXT,
    "body" TEXT,

    CONSTRAINT "airport_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "navaids" (
    "id" INTEGER NOT NULL,
    "filename" TEXT,
    "ident" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "frequency_khz" INTEGER,
    "latitude_deg" DECIMAL(10,7),
    "longitude_deg" DECIMAL(10,7),
    "elevation_ft" INTEGER,
    "iso_country" VARCHAR(2),
    "dme_frequency_khz" INTEGER,
    "dme_channel" TEXT,
    "dme_latitude_deg" DECIMAL(10,7),
    "dme_longitude_deg" DECIMAL(10,7),
    "dme_elevation_ft" INTEGER,
    "slaved_variation_deg" DECIMAL(5,2),
    "magnetic_variation_deg" DECIMAL(5,2),
    "usage_type" TEXT,
    "power" TEXT,
    "associated_airport" TEXT,

    CONSTRAINT "navaids_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "countries_code_key" ON "countries"("code");

-- CreateIndex
CREATE UNIQUE INDEX "regions_code_key" ON "regions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "airports_ident_key" ON "airports"("ident");

-- CreateIndex
CREATE INDEX "airports_iso_country_idx" ON "airports"("iso_country");

-- CreateIndex
CREATE INDEX "airports_iso_region_idx" ON "airports"("iso_region");

-- CreateIndex
CREATE INDEX "airports_iata_code_idx" ON "airports"("iata_code");

-- CreateIndex
CREATE INDEX "airport_frequencies_airport_ref_idx" ON "airport_frequencies"("airport_ref");

-- CreateIndex
CREATE INDEX "runways_airport_ref_idx" ON "runways"("airport_ref");

-- CreateIndex
CREATE INDEX "airport_comments_airport_ref_idx" ON "airport_comments"("airport_ref");

-- CreateIndex
CREATE INDEX "navaids_iso_country_idx" ON "navaids"("iso_country");

-- CreateIndex
CREATE INDEX "navaids_associated_airport_idx" ON "navaids"("associated_airport");

-- AddForeignKey
ALTER TABLE "regions" ADD CONSTRAINT "regions_iso_country_fkey" FOREIGN KEY ("iso_country") REFERENCES "countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "airports" ADD CONSTRAINT "airports_iso_country_fkey" FOREIGN KEY ("iso_country") REFERENCES "countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "airports" ADD CONSTRAINT "airports_iso_region_fkey" FOREIGN KEY ("iso_region") REFERENCES "regions"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "airport_frequencies" ADD CONSTRAINT "airport_frequencies_airport_ref_fkey" FOREIGN KEY ("airport_ref") REFERENCES "airports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runways" ADD CONSTRAINT "runways_airport_ref_fkey" FOREIGN KEY ("airport_ref") REFERENCES "airports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "airport_comments" ADD CONSTRAINT "airport_comments_airport_ref_fkey" FOREIGN KEY ("airport_ref") REFERENCES "airports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "navaids" ADD CONSTRAINT "navaids_iso_country_fkey" FOREIGN KEY ("iso_country") REFERENCES "countries"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "navaids" ADD CONSTRAINT "navaids_associated_airport_fkey" FOREIGN KEY ("associated_airport") REFERENCES "airports"("ident") ON DELETE SET NULL ON UPDATE CASCADE;
