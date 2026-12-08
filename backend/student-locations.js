import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

const directory = new URL('./location-data/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', directory), 'utf8'));
const states = new Map(index.states.map(row => [row[0], row]));
const districts = new Map(index.districts.map(row => [row[0], row]));
const areas = new Map(index.areas.map(row => [row[0], row]));
const unzip = promisify(gunzip);
const cache = new Map();

async function villagesFor(areaCode) {
    const area = areas.get(areaCode);
    if (!area) return null;
    const stateCode = districts.get(area[2])[2];
    if (!cache.has(stateCode)) {
        const load = readFile(new URL(stateCode + '.json.gz', directory))
            .then(unzip)
            .then(data => JSON.parse(data))
            .catch(error => {
                if (cache.get(stateCode) === load) cache.delete(stateCode);
                throw error;
            });
        cache.set(stateCode, load);
        if (cache.size > 4) cache.delete(cache.keys().next().value);
    }
    return (await cache.get(stateCode))[areaCode] || [];
}

export function registerLocations(app, asyncRoute) {
    app.get('/api/locations', (_req, res) => {
        res.set('Cache-Control', 'public, max-age=3600').json(index);
    });
    app.get('/api/locations/:area/villages', asyncRoute(async (req, res) => {
        const villages = await villagesFor(req.params.area);
        if (!villages) return res.status(404).json({ message: 'Unknown sub-district' });
        res.set('Cache-Control', 'public, max-age=3600').json(villages);
    }));
}

export async function validateLocation(input) {
    if (input == null) return null;
    const invalid = () => Object.assign(new Error('Select a valid state, district and sub-district, and enter your village or town.'), { status: 400 });
    const state = states.get(input.stateCode);
    const district = districts.get(input.districtCode);
    const area = areas.get(input.areaCode);
    if (!state || !district || district[2] !== state[0] || !area || area[2] !== district[0]) throw invalid();

    const place = input.villageCode
        ? (await villagesFor(area[0])).find(row => row[0] === input.villageCode)
        : null;
    const manual = typeof input.village === 'string' ? input.village.trim() : '';
    if (input.villageCode ? !place : !manual || manual.length > 120 || /[\u0000-\u001f\u007f]/u.test(manual)) throw invalid();

    return {
        stateCode: state[0], state: state[1],
        districtCode: district[0], district: district[1],
        areaCode: area[0], area: area[1],
        villageCode: place?.[0] || null, village: place?.[1] || manual
    };
}
