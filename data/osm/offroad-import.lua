-- osm2pgsql flex output script for offroad road network
-- Prefers unpaved/offroad segments; includes paved connectors so town-to-town routing works

local roads = osm2pgsql.define_way_table('offroad_roads', {
    { column = 'highway',      type = 'text' },
    { column = 'surface',      type = 'text' },
    { column = 'tracktype',    type = 'text' },
    { column = 'access',       type = 'text' },
    { column = 'smoothness',   type = 'text' },
    { column = 'name',         type = 'text' },
    { column = 'cost',         type = 'real', not_null = true },
    { column = 'reverse_cost', type = 'real', not_null = true },
    { column = 'geom',         type = 'linestring', projection = 4326 },
}, { ids = { type = 'way', id_column = 'id' } })

local OFFROAD_HIGHWAY = {
    track     = true,
    path      = true,
    bridleway = true,
}

-- Paved/low-priority links so the graph stays connected between towns
local CONNECTOR_HIGHWAY = {
    unclassified  = true,
    residential   = true,
    living_street = true,
    service       = true,
    tertiary      = true,
    secondary     = true,
}

local UNPAVED_SURFACE = {
    unpaved       = true,
    gravel        = true,
    fine_gravel   = true,
    dirt          = true,
    ground        = true,
    grass         = true,
    sand          = true,
    mud           = true,
    compacted     = true,
    pebblestone   = true,
    rock          = true,
    earth         = true,
    grass_paver   = true,
}

local TRACKTYPE_COST = {
    grade1 = 1.0,
    grade2 = 1.3,
    grade3 = 1.7,
    grade4 = 2.5,
    grade5 = 4.0,
}

local SURFACE_COST = {
    compacted   = 1.1,
    gravel      = 1.2,
    fine_gravel = 1.2,
    pebblestone = 1.3,
    unpaved     = 1.4,
    dirt        = 1.5,
    ground      = 1.5,
    earth       = 1.5,
    grass_paver = 1.6,
    grass       = 1.8,
    rock        = 2.0,
    sand        = 2.5,
    mud         = 3.5,
}

local CONNECTOR_COST = {
    unclassified  = 3.0,
    residential   = 4.0,
    living_street = 4.0,
    service       = 5.0,
    tertiary      = 6.0,
    secondary     = 8.0,
}

function osm2pgsql.process_way(object)
    local tags = object.tags
    local hw = tags.highway
    local sf = tags.surface

    if not hw then return end

    local is_offroad = OFFROAD_HIGHWAY[hw] or (sf and UNPAVED_SURFACE[sf])
    local is_connector = CONNECTOR_HIGHWAY[hw]
    if not is_offroad and not is_connector then return end

    local access = tags.access
    if access == 'private' or access == 'no' then return end

    local cost_mult = 1.5

    if is_offroad then
        if tags.tracktype and TRACKTYPE_COST[tags.tracktype] then
            cost_mult = TRACKTYPE_COST[tags.tracktype]
        elseif sf and SURFACE_COST[sf] then
            cost_mult = SURFACE_COST[sf]
        elseif hw == 'path' or hw == 'bridleway' then
            cost_mult = 2.0
        end
    else
        cost_mult = CONNECTOR_COST[hw] or 5.0
    end

    local oneway = tags.oneway
    local reverse_cost_mult = cost_mult
    if oneway == 'yes' or oneway == '1' or oneway == 'true' then
        reverse_cost_mult = 1e10
    end

    roads:insert({
        highway      = hw,
        surface      = sf,
        tracktype    = tags.tracktype,
        access       = access,
        smoothness   = tags.smoothness,
        name         = tags.name,
        cost         = cost_mult,
        reverse_cost = reverse_cost_mult,
        geom         = object:as_linestring(),
    })
end
