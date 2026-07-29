import { Injectable } from '@nestjs/common';
import type { GeoJsonFeatureCollection } from './offroad.types';

@Injectable()
export class OffroadGpxService {
  toGpx(route: GeoJsonFeatureCollection, name = 'Offroad route'): string {
    const points = this.extractPoints(route);

    const trkpts = points
      .map(([lon, lat]) => `    <trkpt lat="${lat}" lon="${lon}"></trkpt>`)
      .join('\n');

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="Navira Offroad Planner"',
      '  xmlns="http://www.topografix.com/GPX/1/1"',
      '  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
      '  xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
      '  <trk>',
      `    <name>${this.escapeXml(name)}</name>`,
      '    <trkseg>',
      trkpts,
      '    </trkseg>',
      '  </trk>',
      '</gpx>',
    ].join('\n');
  }

  private extractPoints(route: GeoJsonFeatureCollection): [number, number][] {
    const points: [number, number][] = [];

    for (const feature of route.features) {
      const geom = feature.geometry;

      if (geom?.type !== 'LineString' || !geom.coordinates?.length) {
        continue;
      }

      const start = points.length > 0 ? points[points.length - 1] : null;
      const firstCoord = geom.coordinates[0];

      if (
        start &&
        firstCoord &&
        Math.abs(start[0] - firstCoord[0]) < 0.00001 &&
        Math.abs(start[1] - firstCoord[1]) < 0.00001
      ) {
        points.push(...geom.coordinates.slice(1));
      } else {
        points.push(...geom.coordinates);
      }
    }

    return points;
  }

  private escapeXml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
}
