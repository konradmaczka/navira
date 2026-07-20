import { Injectable } from '@nestjs/common';
import { FlightsQueryService } from '../flights/flights-query.service';
import { RedisService } from '../redis/redis.service';

type RouteResult = {
  found: boolean;
  originIata: string;
  destinationIata: string;
  path: string[];
  stops: number;
  message?: string;
};

const GRAPH_CACHE_KEY = 'flight-route-graph';
const GRAPH_CACHE_TTL = 3600;

@Injectable()
export class RouteService {
  constructor(
    private readonly flightsQuery: FlightsQueryService,
    private readonly redis: RedisService,
  ) {}

  async findRoute(
    originIata: string,
    destinationIata: string,
    maxStops = 3,
  ): Promise<RouteResult> {
    const origin = originIata.toUpperCase();
    const destination = destinationIata.toUpperCase();

    if (origin === destination) {
      return {
        found: true,
        originIata: origin,
        destinationIata: destination,
        path: [origin],
        stops: 0,
      };
    }

    const graph = await this.getGraph();

    if (!graph.has(origin)) {
      return {
        found: false,
        originIata: origin,
        destinationIata: destination,
        path: [],
        stops: -1,
        message: `Brak lotów z lotniska ${origin} w bazie danych.`,
      };
    }

    const maxPathLength = maxStops + 1;
    const queue: string[][] = [[origin]];
    const visited = new Set<string>([origin]);

    while (queue.length > 0) {
      const path = queue.shift()!;

      if (path.length > maxPathLength) {
        continue;
      }

      const current = path[path.length - 1];

      if (current === destination) {
        return {
          found: true,
          originIata: origin,
          destinationIata: destination,
          path,
          stops: path.length - 1,
        };
      }

      const neighbors = graph.get(current) ?? [];

      for (const next of neighbors) {
        if (visited.has(next)) {
          continue;
        }

        visited.add(next);
        queue.push([...path, next]);
      }
    }

    return {
      found: false,
      originIata: origin,
      destinationIata: destination,
      path: [],
      stops: -1,
      message: `Nie znaleziono trasy z ${origin} do ${destination} z maks. ${maxStops} przesiadkami.`,
    };
  }

  private async getGraph(): Promise<Map<string, string[]>> {
    const cached =
      await this.redis.get<Record<string, string[]>>(GRAPH_CACHE_KEY);

    if (cached) {
      return new Map(Object.entries(cached));
    }

    const edges = await this.flightsQuery.getRouteEdges();
    const graph = new Map<string, string[]>();

    for (const edge of edges) {
      const neighbors = graph.get(edge.from) ?? [];

      if (!neighbors.includes(edge.to)) {
        neighbors.push(edge.to);
      }

      graph.set(edge.from, neighbors);
    }

    await this.redis.set(
      GRAPH_CACHE_KEY,
      Object.fromEntries(graph.entries()),
      GRAPH_CACHE_TTL,
    );

    return graph;
  }
}
