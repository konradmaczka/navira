import { Injectable } from '@nestjs/common';
import { tool } from '@langchain/core/tools';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { z } from 'zod';
import { OffroadRoutingService } from './offroad-routing.service';
import { OffroadGpxService } from './offroad-gpx.service';
import type { GeoJsonFeatureCollection } from './offroad.types';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

@Injectable()
export class OffroadToolsFactory {
  constructor(
    private readonly routingService: OffroadRoutingService,
    private readonly gpxService: OffroadGpxService,
  ) {}

  createTools(): StructuredToolInterface[] {
    return [
      this.createGeocodeLocationTool(),
      this.createPlanRouteTool(),
      this.createExportGpxTool(),
    ];
  }

  private createGeocodeLocationTool(): StructuredToolInterface {
    return tool(
      async ({ name }) => {
        const url = `${NOMINATIM_URL}?q=${encodeURIComponent(name)}&format=json&limit=1`;

        const response = await fetch(url, {
          headers: { 'User-Agent': 'Navira/1.0 (offroad-planner)' },
        });

        if (!response.ok) {
          return JSON.stringify({
            error: `Geocoding failed: ${response.status}`,
          });
        }

        const results = (await response.json()) as Array<{
          lat: string;
          lon: string;
          display_name: string;
        }>;

        if (!results.length) {
          return JSON.stringify({
            error: `Nie znaleziono lokalizacji: ${name}`,
          });
        }

        const first = results[0];

        return JSON.stringify({
          name,
          displayName: first.display_name,
          lat: parseFloat(first.lat),
          lon: parseFloat(first.lon),
        });
      },
      {
        name: 'geocode_location',
        description:
          'Converts a place name (city, landmark, address) to GPS coordinates (lat/lon). Use before plan_offroad_route when the user provides place names instead of coordinates.',
        schema: z.object({
          name: z
            .string()
            .describe('Place name, e.g. "Kraków", "Gibraltar", "Zakopane"'),
        }),
      },
    );
  }

  private createPlanRouteTool(): StructuredToolInterface {
    return tool(
      async ({ startLat, startLon, endLat, endLon }) => {
        const result = await this.routingService.findRoute({
          start: { lat: startLat, lon: startLon },
          end: { lat: endLat, lon: endLon },
        });

        if (!result) {
          return JSON.stringify({
            found: false,
            message:
              'Nie udało się wyznaczyć ciągłej trasy w sieci offroad między tymi punktami (graf może być niespójny albo punkty są poza zaimportowanym obszarem).',
          });
        }

        const surfaceSummary = result.surfaceBreakdown
          .map((s) => `${s.label} ${s.percent}% (${s.distanceKm} km)`)
          .join(', ');

        return JSON.stringify({
          found: true,
          distanceKm: result.distanceKm,
          durationEstimateMin: result.durationEstimateMin,
          segmentCount: result.segmentCount,
          surfaceBreakdown: result.surfaceBreakdown,
          route: result.route,
          message: `Wyznaczono trasę: ${result.distanceKm} km, ~${result.durationEstimateMin} min, ${result.segmentCount} odcinków. Udział nawierzchni: ${surfaceSummary}.`,
        });
      },
      {
        name: 'plan_offroad_route',
        description:
          'Plans an offroad route between two GPS coordinates using the road network database (unpaved roads, tracks, gravel paths). Returns GeoJSON route with distance, estimated duration, and surfaceBreakdown percentages (asfalt/szuter/grunt/…).',
        schema: z.object({
          startLat: z.number().describe('Start latitude (decimal degrees)'),
          startLon: z.number().describe('Start longitude (decimal degrees)'),
          endLat: z.number().describe('End latitude (decimal degrees)'),
          endLon: z.number().describe('End longitude (decimal degrees)'),
        }),
      },
    );
  }

  private createExportGpxTool(): StructuredToolInterface {
    return tool(
      ({ routeJson, routeName }) => {
        let route: GeoJsonFeatureCollection;

        try {
          route = (
            typeof routeJson === 'string' ? JSON.parse(routeJson) : routeJson
          ) as GeoJsonFeatureCollection;
        } catch {
          return JSON.stringify({ error: 'Invalid route GeoJSON' });
        }

        const gpx = this.gpxService.toGpx(route, routeName ?? 'Trasa offroad');

        return JSON.stringify({
          gpxContent: gpx,
          message:
            'Plik GPX wygenerowany. Użytkownik może go pobrać przyciskiem na mapie.',
        });
      },
      {
        name: 'export_route_gpx',
        description:
          'Generates a GPX file for a route returned by plan_offroad_route. Pass the route GeoJSON FeatureCollection as a JSON string.',
        schema: z.object({
          routeJson: z
            .string()
            .describe(
              'GeoJSON FeatureCollection of the route (as JSON string)',
            ),
          routeName: z
            .string()
            .optional()
            .describe('Name for the GPX track, default "Trasa offroad"'),
        }),
      },
    );
  }
}
