import { drainStartupQueue } from './startupDrain.ts';
import { tuned } from '../dev/tuning.ts';
import { frameStats } from '../engine/frameStats.ts';
import { LOW_POLY } from '../engine/style.ts';
import { RoadsideLife, type LifeDensity } from './roadsideLife.ts';
import { RoadsidePeople } from './roadsidePeople.ts';
import { SkyLife } from './skyLife.ts';
import { VillageProps } from './villageProps.ts';
import * as THREE from 'three/webgpu';
import { baseRouteId, type RouteData, type RouteTrack } from '@allezrobert/shared';
import type { QualitySettings } from '../engine/quality.ts';
import { Environment, type EnvironmentState, type Season } from './environment.ts';
import { TerrainManager } from './terrain.ts';
import { Vegetation } from './vegetation.ts';
import { Buildings } from './buildings.ts';
import { RoadMesh, SHOULDER } from './road.ts';
import { RouteFootprint } from './ribbon.ts';
import { LandProbe } from './lowPolyKit.ts';
import { PolyRoads } from './polyRoads.ts';
import { RoadNetwork, setTrailVerge, setTrailWet } from './network.ts';
import { setIslandGraph, setIslandNight } from './polyOutdoor.ts';
import { IslandDiscovery } from './islandDiscover.ts';
import { polyWorld, setActivePolyWorld } from './polyWorlds.ts';
import { getLang } from '../i18n/index.ts';
import { RoadHeightField, setCurrentRoadHeight } from './roadHeight.ts';
import { inVerriere } from './lands/verriereTrack.ts';
import { inVelodrome, TRACK_WORLD, velodromeSurfaceAt } from './lands/velodromes.ts';
import { FallingLeaves, Rain, Snow } from './weather.ts';
import { GrassField } from './grass.ts';
import { WaterSystem } from './water.ts';
import { Railways } from './railways.ts';
import { Dust, surfaceUnder } from './dust.ts';
import { ChimneySmoke, heatingAmount } from './chimneySmoke.ts';
import { ChristmasSky, isChristmasTime } from './christmasSky.ts';
import { FarTerrain } from './horizon.ts';
import { alpineProfile } from './alpine.ts';
import { buildRoadProximity } from './roadProximity.ts';
import { soundSourcesForTile, type SoundSource } from '../audio/spatial.ts';
import type { WorldSource } from './types.ts';

/**
 * Tuiles construites avant le départ, autour du coureur (rayon en tuiles de 1 km) : 1 = les 9 plus proches. Mesure du
 * 29/11/2026 (Bêta, Longchamp, préréglage bas) : préparation de 24 à 15,5 s, et de 112 à 84 s processeur bridé ×4.
 * ?preloadradius=N pour comparer (?preloadradius=99 : tout le voisinage, comme avant).
 */
const START_TILE_RADIUS = 1;
function startTileRadius(): number {
  const p = Number(new URLSearchParams(globalThis.location?.search ?? '').get('preloadradius') ?? NaN);
  return Number.isFinite(p) && p >= 0 ? p : START_TILE_RADIUS;
}

const FX_PARAMS = new URLSearchParams(globalThis.location?.search ?? '');

/** Assemble le monde : environnement, terrain streamé, route, végétation, bâtiments. */
/** Temps accordé par image à la construction des tuiles arrivées (ms). */
const WORK_BUDGET_MS = 4;

export class World {
  readonly env: Environment;
  readonly terrain: TerrainManager;
  readonly vegetation: Vegetation;
  readonly buildings: Buildings;
  readonly road: RoadMesh;
  readonly network: RoadNetwork;
  /** Monde ouvert : hauteur de la chaussée dessinée par le réseau (roues posées dessus, main.ts) ; null sinon. */
  readonly roadHeight: RoadHeightField | null;
  readonly rain: Rain;
  /** L'hiver, la pluie tombe en neige ; l'automne, quelques feuilles tombent (?neigetombe=0 / ?feuilles=0 pour couper). */
  readonly snow = new Snow();
  readonly leaves = new FallingLeaves();
  readonly grass: GrassField;
  readonly water: WaterSystem;
  readonly railways: Railways;
  readonly dust: Dust;
  /** Fumée des cheminées proches (?fumee=0 pour couper). */
  readonly smoke = new ChimneySmoke();
  /** Noël (1er décembre – 6 janvier) : étoile et traîneau dans le ciel du soir. */
  readonly christmas = isChristmasTime() ? new ChristmasSky() : null;
  /** Style jeu vidéo : abords peuplés (clôtures, poteaux, fleurs, animaux). */
  readonly life: RoadsideLife | null = null;
  /** Style jeu vidéo : marquages au sol et panneaux, d'après le graphe routier (null ailleurs). */
  private readonly polyRoads: PolyRoads | null = null;
  /** Lieux à découvrir de l'île (médailles), mode Poly sur l'île seulement. */
  private readonly discovery: IslandDiscovery | null = null;
  /** Style jeu vidéo : joggeurs, promeneurs, enfants, pêcheurs, footballeurs. */
  readonly people: RoadsidePeople | null = null;
  /** Style jeu vidéo : oiseaux et papillons. */
  readonly sky: SkyLife | null = null;
  /** Style réaliste : fontaines des villages (modèles générés, tools/blender/props). */
  readonly villageProps: VillageProps | null = null;
  /** Relief lointain (montagnes au-delà des tuiles), chargé en arrière-plan s'il existe. */
  horizon: FarTerrain | null = null;
  private disposed = false;
  /** Revêtement sous chaque émetteur de poussière (recalculé tous les 8 m). */
  private readonly surfaceCache = new Map<string, { x: number; z: number; unpaved: boolean; dusty: boolean }>();
  /** Contrôle visuel (?dust=force) : tout chemin est traité comme non revêtu. */
  forceUnpaved = new URLSearchParams(location.search).get('dust') === 'force';
  readonly source: WorldSource;
  private readonly scene: THREE.Scene;
  private readonly track: RouteTrack;
  private lastFocusTile = '';
  private updating = false;
  /** Sens de marche lissé (pour précharger les tuiles de devant) et dernière tuile préchargée. */
  private readonly lastFocus = new THREE.Vector3(Number.NaN, 0, 0);
  private readonly heading = new THREE.Vector2();
  /** Point visé par le préchargement et sa tuile (objets de travail de `prefetchAhead`). */
  private readonly aheadPoint = new THREE.Vector3();
  private aheadTx = Number.NaN;
  private aheadTz = Number.NaN;
  private aheadKey = '';
  private prefetchKey = '';
  private retryAcc = 0;
  private lastHour = Number.NaN;
  /** Sources sonores positionnées par tuile (tags OSM). */
  readonly soundSources = new Map<string, SoundSource[]>();
  private lifeVersion = -1;
  private lifeFailed = false;
  private villagePropsFailed = false;
  /** Tuiles dont la végétation est plantée. */
  private readonly vegReady = new Set<string>();

  constructor(scene: THREE.Scene, source: WorldSource, route: RouteData, track: RouteTrack, q: QualitySettings, envState: EnvironmentState) {
    this.scene = scene;
    this.source = source;
    this.track = track;
    this.env = new Environment(scene, q, envState);
    // Brume de vallée calée sur le point le plus bas de l'itinéraire (fond de vallée).
    let low = Infinity;
    for (const p of route.points) if (p.y < low) low = p.y;
    if (Number.isFinite(low)) this.env.setMistBase(low + 10);
    this.terrain = new TerrainManager(source, q, envState.season);
    setTrailVerge(envState.season);
    setIslandGraph(() => source.open?.graph);
    setActivePolyWorld(source.id);
    // Emprise du ruban : terrain abaissé dessous, réseau OSM découpé à son bord. Monde ouvert :
    // toutes les routes sont déjà creusées et dessinées par le réseau, pas de ruban d'itinéraire.
    const open = !!source.open;
    const footprint = open ? null : new RouteFootprint(route.points, route.loop, route.roadWidthM / 2, SHOULDER);
    this.terrain.footprint = footprint;
    // routes des tuiles : identifiant du parcours d'origine (sans sens ni départ)
    // Style jeu vidéo, monde ouvert : l'itinéraire est dessiné par le réseau, le sol le peint aussi en enrobé.
    this.terrain.activeRoute = LOW_POLY && open ? null : baseRouteId(route.id);
    scene.add(this.terrain.group);
    this.road = new RoadMesh(route);
    this.road.mesh.visible = !open;
    scene.add(this.road.mesh);

    // Pas d'arbre sur la route ni à moins de 4 m du bord de chaussée.
    const half = route.roadWidthM / 2 + 4;
    const nearRoad = buildRoadProximity(route, half);
    const groundAt = (x: number, z: number) => this.terrain.heightAt(x, z);
    // Arbres réels (LiDAR) : seule la chaussée est interdite, les haies de bord de route restent.
    const onRoadEdge = buildRoadProximity(route, route.roadWidthM / 2 + 0.6);
    // Ruban de l'itinéraire (hors monde ouvert) : aucun houppier au-dessus, comme pour les routes OSM.
    const routeRoads = open ? [] : [{ pts: route.points.flatMap((p) => [p.x, p.z]), half: route.roadWidthM / 2 + SHOULDER }];
    // Vélodrome couvert de la Verrière : pas d'arbre dans la salle (lands/verriereHall.ts).
    const inHall = source.id === TRACK_WORLD ? inVelodrome : () => false;
    this.vegetation = new Vegetation(q, envState.season, groundAt, (x, z) => inHall(x, z) || nearRoad(x, z), (x, z) => inHall(x, z) || onRoadEdge(x, z), routeRoads);
    this.vegetation.setWorld(source.id);
    scene.add(this.vegetation.group);
    this.buildings = new Buildings(groundAt, q.propDensity);
    this.buildings.setWorld(source.id);
    // Pas de bâtiment sur l'itinéraire roulé (le tracé GPS s'écarte des voies OSM, souvent plus étroites). Monde
    // à graphe routier : ruban masqué, la chaussée dessinée est celle d'OSM ; seul le passage du coureur compte.
    this.buildings.setRoute(route.points.flatMap((p) => [p.x, p.z]), open ? Math.min(2, route.roadWidthM / 2) : route.roadWidthM / 2);
    scene.add(this.buildings.group);
    this.network = new RoadNetwork(open ? '' : baseRouteId(route.id), groundAt, footprint, open, q.lampLights);
    // ?roadsnap=0 : roues de nouveau sur le profil de l'itinéraire (comparaison).
    const verriere = source.id === TRACK_WORLD;
    track.displaySurfaceAt = verriere ? velodromeSurfaceAt : undefined;
    this.roadHeight = open && new URLSearchParams(globalThis.location?.search ?? '').get('roadsnap') !== '0'
      ? new RoadHeightField(verriere ? velodromeSurfaceAt : undefined) : null;
    setCurrentRoadHeight(this.roadHeight);
    scene.add(this.network.lampLights.group);
    this.network.defer = (tile, run) => this.terrain.work.defer(run, this.terrain.distTo(tile.tx, tile.tz), 'rues');
    this.network.parked.reach = { low: 0.55, medium: 0.8, high: 1, ultra: 1.4 }[q.level];
    this.network.passers.max = { low: 14, medium: 28, high: 45, ultra: 70 }[q.level];
    this.network.distanceTo = (tile) => this.terrain.distTo(tile.tx, tile.tz);
    this.network.setShopWalls((id) => this.buildings.shopWalls(id));
    scene.add(this.network.group);
    this.rain = new Rain();
    scene.add(this.rain.mesh);
    scene.add(this.snow.mesh, this.leaves.mesh);
    // Herbe tenue à 1 m du bord (les touffes penchées ne débordent plus sur l'enrobé).
    const onAsphalt = buildRoadProximity(route, route.roadWidthM / 2 + 1.0);
    this.grass = new GrassField(q, envState.season, (x, z) => this.terrain.getTile(...this.terrain.tileCoord(x, z)), groundAt,
      (x, z) => (verriere && inVelodrome(x, z)) || onAsphalt(x, z));
    this.grass.setWorld(source.id);
    scene.add(this.grass.mesh);
    this.water = new WaterSystem(q, envState.season, groundAt, nearRoad);
    if (source.sea) this.water.setSea(source.sea.levelM, source.bounds);
    scene.add(this.water.group);
    this.railways = new Railways(q, groundAt);
    this.railways.clock = envState.hour * 3600;
    scene.add(this.railways.group);
    this.dust = new Dust(q);
    scene.add(this.dust.sprite);
    scene.add(this.smoke.mesh);
    if (this.christmas) scene.add(this.christmas.group);
    // Style jeu vidéo : clôtures, poteaux, fleurs et animaux le long du parcours (monde plus vivant).
    if (LOW_POLY) {
      // Tuile prise en compte une fois sa végétation plantée (les animaux évitent les arbres).
      const lifeTile = (x: number, z: number) => {
        const t = this.terrain.getTile(...this.terrain.tileCoord(x, z));
        return t && this.vegReady.has(t.id) ? t : undefined;
      };
      // Trottoirs compris (dalles au-dessus du terrain) : animaux, bornes, poubelles et passants y posaient les pieds dessous.
      const standAt = (x: number, z: number) => {
        const g = groundAt(x, z);
        // tuile du point seulement : appelé des milliers de fois par tronçon
        const id = this.terrain.getTile(...this.terrain.tileCoord(x, z))?.id;
        const w = id ? this.network.walkHeightAt(x, z, id) : Number.NaN;
        return w > g ? w : g;
      };
      this.life = new RoadsideLife(track, standAt, lifeTile, lifeDensity(q), (a, b, c, d) => this.treesIn(a, b, c, d), envState.season);
      scene.add(this.life.group);
      this.people = new RoadsidePeople(this.life, standAt, lifeDensity(q).people);
      scene.add(this.people.group);
      if (source.open) {
        this.polyRoads = new PolyRoads(new LandProbe(lifeTile, standAt), () => source.open?.graph, () => source.open?.places ?? []);
        const pw = polyWorld(source.id);
        if (pw) this.discovery = new IslandDiscovery(getLang() === 'en' ? 'en' : 'fr', pw.discover, pw.foundKey);
        this.polyRoads.setTaken(townSignSpots(track));
        scene.add(this.polyRoads.group);
      }
      this.sky = new SkyLife(this.life);
      scene.add(this.sky.group);
      if (import.meta.env.DEV) (globalThis as { __life?: RoadsideLife }).__life = this.life;
      if (import.meta.env.DEV) (globalThis as { __world?: World }).__world = this;
    } else {
      const propsTile = (x: number, z: number) => {
        const t = this.terrain.getTile(...this.terrain.tileCoord(x, z));
        return t && this.vegReady.has(t.id) ? t : undefined;
      };
      this.villageProps = new VillageProps(track, groundAt, propsTile, lifeDensity(q).props, (a, b, c, d) => this.treesIn(a, b, c, d));
      scene.add(this.villageProps.group);
    }

    void source
      .loadHorizon?.()
      .then((grid) => {
        if (!grid || this.disposed) return;
        this.horizon = new FarTerrain(grid, source, q, this.env.state.season, alpineProfile(source.id));
        this.horizon.requestFocus(this.focusTile[0] * source.tileSize + 1, this.focusTile[1] * source.tileSize + 1);
        this.horizon.commitFocus();
        scene.add(this.horizon.mesh);
      })
      .catch((err) => console.warn('Relief lointain indisponible', err));

    // Décor fixe (rien n'y bouge après sa pose) : matrices calculées une fois, plus à chaque image.
    for (const g of [this.terrain.group, this.buildings.group, this.network.group, this.vegetation.group, this.water.group, this.railways.group]) freezeStatic(g);
    // Fontaines, bancs et puits des villages : posés une fois, jamais déplacés (leur niveau de détail ne change que la
    // visibilité des deux variantes, pas leurs matrices).
    if (this.villageProps) freezeStatic(this.villageProps.group);

    // Entités d'une tuile construites par étapes (bâtiments, routes, végétation…) dans le budget de
    // chaque image, plutôt que toutes d'un coup au moment où la tuile arrive (saccades en roulant).
    this.terrain.onTileLoaded = (tile, alive) => {
      this.soundSources.set(tile.id, soundSourcesForTile(tile));
      const priority = this.terrain.distTo(tile.tx, tile.tz);
      for (const [label, step] of [
        ['bâtiments', () => this.buildings.addTileSteps(tile)],
        [
          'routes',
          function* (this: World) {
            yield* this.network.addTileSteps(tile);
            this.roadHeight?.addTile(tile);
          }.bind(this),
        ],
        [
          'végétation',
          function* (this: World) {
            yield* this.vegetation.addTileSteps(tile);
            this.vegReady.add(tile.id);
          }.bind(this),
        ],
        ['eau', () => this.water.addTile(tile)],
        ['rails', () => this.railways.addTile(tile)],
      ] as const)
        // Étape découpée (itérateur) : la tuile doit être encore chargée à chaque reprise, sinon elle est abandonnée.
        this.terrain.work.defer(() => (alive() ? whileAlive(step(), alive) : undefined), priority, label);
    };
    this.terrain.onTileUnloaded = (tile) => {
      this.soundSources.delete(tile.id);
      this.vegReady.delete(tile.id);
      this.buildings.removeTile(tile);
      this.network.removeTile(tile);
      this.roadHeight?.removeTile(tile);
      this.vegetation.removeTile(tile);
      this.water.removeTile(tile);
      this.railways.removeTile(tile);
    };
  }

  private focusTile: [number, number] = [0, 0];

  /** Charge le voisinage initial (à attendre avant le départ). */
  async preload(focus: THREE.Vector3, onTile?: (done: number, total: number) => void): Promise<void> {
    this.focusTile = this.terrain.tileCoord(focus.x, focus.z);
    this.vegetation.update(focus);
    if (new URLSearchParams(globalThis.location?.search ?? '').get('startflush') === '1') {
      await this.terrain.update(focus, onTile);
      this.terrain.work.flush();
    } else {
      // Le téléchargement et la construction se partagent l'étape de chargement des tuiles.
      // Avant le départ, seulement les tuiles proches (START_TILE_RADIUS) : le reste se construit en roulant, dès la
      // première image. Les 21 tuiles du préréglage bas prenaient 62 s sur une petite machine (29/11/2026).
      await this.terrain.update(focus, onTile && ((done, total) => onTile(total ? done / total : 1, 2)), startTileRadius());
      await drainStartupQueue(this.terrain.work, onTile && ((fraction) => onTile(1 + fraction, 2)));
    }
    // Salle du vélodrome : montée ici, sinon on partait dans un pré, les coureurs en l'air sur un virage invisible.
    while (this.life?.buildAtStart(focus)) await new Promise<void>((done) => setTimeout(done, 0));
    // Rayon réduit au départ : le chargement complet part dès la première image de la sortie.
    this.lastFocusTile = '';
  }

  /**
   * Préchargement : à mi-tuile du bord dans le sens de marche, les tuiles voulues autour du point
   * situé devant sont téléchargées et décodées à l'avance ; en changeant de tuile, il ne reste qu'à
   * les construire (par étapes).
   */
  private prefetchAhead(focus: THREE.Vector3): void {
    if (Number.isFinite(this.lastFocus.x)) {
      const dx = focus.x - this.lastFocus.x;
      const dz = focus.z - this.lastFocus.z;
      if (dx * dx + dz * dz > 1e-6 && dx * dx + dz * dz < 400) {
        // (sans objet intermédiaire : appelé à chaque image)
        this.heading.multiplyScalar(0.95);
        this.heading.x += dx * 0.05;
        this.heading.y += dz * 0.05;
      }
    }
    this.lastFocus.copy(focus);
    const len = this.heading.length();
    if (len < 1e-4) return;
    const T = this.terrain.tileSizeM;
    const lead = T * 0.5;
    const ahead = this.aheadPoint.set(focus.x + (this.heading.x / len) * lead, focus.y, focus.z + (this.heading.y / len) * lead);
    // La clé (chaîne) n'est refaite que quand le point visé change de tuile.
    const atx = Math.floor(ahead.x / T);
    const atz = Math.floor(ahead.z / T);
    if (atx !== this.aheadTx || atz !== this.aheadTz) {
      this.aheadTx = atx;
      this.aheadTz = atz;
      this.aheadKey = `${atx}_${atz}`;
    }
    const key = this.aheadKey;
    if (key === this.prefetchKey || key === this.lastFocusTile) return;
    this.prefetchKey = key;
    this.terrain.prefetch(ahead);
  }

  setSeason(season: Season): void {
    this.env.state.season = season;
    this.terrain.setSeason(season);
    setTrailVerge(season);
    this.vegetation.setSeason(season);
    this.grass.setSeason(season);
    this.water.setSeason(season);
    this.horizon?.setSeason(season);
    this.life?.setSeason(season);
  }

  setQuality(q: QualitySettings): void {
    this.env.applyQuality(q);
    this.terrain.setQuality(q);
    this.vegetation.setQuality(q);
    this.water.setQuality(q);
    this.horizon?.setQuality(q);
    this.life?.setDensity(lifeDensity(q));
    this.villageProps?.setDensity(lifeDensity(q).props);
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.env.update(dt, focus);
    const tv = frameStats.enabled ? performance.now() : 0;
    this.vegetation.update(focus);
    if (frameStats.enabled) frameStats.add('végétation (détail)', performance.now() - tv);
    this.grass.update(focus);
    this.updateLife(dt, focus);
    this.discovery?.check(focus.x, focus.z);
    setIslandNight(this.nightFactor(), this.env.state.hour);
    this.updateVillageProps(focus);
    const w = this.env.state.weather;
    this.road.wetness.value = w.rain;
    // Réglage « forcer la pluie » (?reglages) : chaussée mouillée quel que soit le ciel.
    this.network.wetness.value = Math.max(w.rain, tuned('pluie.forcer', 0));
    setTrailWet(this.network.wetness.value);
    this.network.night.value = this.nightFactor() > 0.3 ? 1 : 0;
    this.network.updateLights(dt, focus);
    this.network.parked.update(focus);
    this.network.passers.update(dt, focus);
    this.terrain.wetness.value = w.rain * 0.8;
    this.vegetation.windStrength.value = 0.15 + w.windMs * 0.06;
    this.grass.wind.value = 0.25 + w.windMs * 0.08;
    // Sens du vent (vers où il souffle), commun aux arbres, à l'herbe, à l'eau et à la poussière.
    const wx = -Math.sin(w.windFrom);
    const wz = Math.cos(w.windFrom);
    (this.vegetation.windDir.value as THREE.Vector2).set(wx, wz);
    (this.grass.windDir.value as THREE.Vector2).set(wx, wz);
    (this.water.windDir.value as THREE.Vector2).set(wx, wz);
    this.water.windMs.value = w.windMs;
    this.water.rain.value = w.rain;
    // L'eau reflète le ciel (zénith) et l'horizon (brume) du moment.
    this.water.skyColor.value.copy(this.env.hemi.color);
    this.water.horizonColor.value.copy(this.env.fog.color);
    this.water.fakeSky.value = this.scene.environment ? 0.2 : 1;
    if (this.horizon) {
      this.horizon.orderFor(focus.x, focus.z);
      this.horizon.fogColor.value.copy(this.env.fog.color);
      this.horizon.fogDensity.value = this.env.fog.density;
      this.horizon.skyColor.value.copy(this.env.hemi.color);
      this.horizon.fogSunColor.value.copy(this.env.sceneFog.sunColor.value);
      (this.horizon.sunDir.value as THREE.Vector3).copy(this.env.sceneFog.sunDir.value as THREE.Vector3);
    }
    const winter = this.env.state.season === 'winter' && FX_PARAMS.get('neigetombe') !== '0';
    // Salle couverte du vélodrome : ni pluie, ni neige, ni feuilles mortes.
    const indoors = this.source.id === TRACK_WORLD && inVerriere(focus.x, focus.z);
    this.rain.update(winter || indoors ? 0 : w.rain, w.windMs, w.windFrom);
    this.snow.update(winter && !indoors ? w.rain : 0, w.windMs, w.windFrom);
    this.christmas?.update(dt, focus, THREE.MathUtils.smoothstep(this.nightFactor(), 0.05, 0.6) * (1 - w.clouds * 0.8));
    this.smoke.update(dt, focus.x, focus.z, this.buildings.chimneys.values(), FX_PARAMS.get('fumee') === '0' ? 0 : heatingAmount(this.env.state.season, this.env.state.hour) * (1 - w.rain * 0.6), w.windMs, w.windFrom);
    this.leaves.update(!indoors && this.env.state.season === 'autumn' && FX_PARAMS.get('feuilles') !== '0' ? 0.3 + Math.min(0.7, w.windMs / 10) : 0, w.windMs, w.windFrom);
    const buildingNight = this.nightFactor();
    this.buildings.night.value = THREE.MathUtils.smoothstep(buildingNight, 0.28, 0.8);
    this.railways.night.value = this.nightFactor() > 0.25 ? 1 : 0;
    // Horloge des trains : l'heure choisie (peut changer au menu) plus le temps écoulé.
    if (Math.abs(this.railways.clock / 3600 - this.env.state.hour) > 1 && Math.abs(this.lastHour - this.env.state.hour) > 1e-6) this.railways.clock = this.env.state.hour * 3600;
    this.lastHour = this.env.state.hour;
    this.railways.update(dt);
    this.dust.update(dt);
    (this.dust.windDir.value as THREE.Vector2).set(wx, wz);
    this.dust.windMs.value = w.windMs;
    // Construction étalée : quelques millisecondes par image pour les tuiles arrivées.
    this.terrain.work.pump(WORK_BUDGET_MS);
    this.prefetchAhead(focus);
    // Streaming : à chaque changement de tuile, on recharge le voisinage.
    const ft = this.terrain.tileCoord(focus.x, focus.z);
    const key = ft.join('_');
    // Nouvelle tentative périodique pour les tuiles manquantes (génération en cours, réseau).
    this.retryAcc += dt;
    if (this.retryAcc > 10) {
      this.retryAcc = 0;
      this.lastFocusTile = '';
    }
    if (key !== this.lastFocusTile && !this.updating) {
      this.lastFocusTile = key;
      this.focusTile = ft;
      this.updating = true;
      this.horizon?.requestFocus(focus.x, focus.z);
      this.terrain.update(focus).finally(() => {
        this.updating = false;
        this.horizon?.commitFocus();
      });
    }
  }

  /**
   * Monde ouvert : l'itinéraire roulé est celui du navigateur (créé au départ de la sortie, après le
   * monde). Le décor des abords et ses personnages suivent ce nouvel itinéraire.
   */
  setTrack(track: RouteTrack): void {
    if (!track) return;
    this.villageProps?.setTrack(track);
    if (!this.life) return;
    this.life.setTrack(track);
    this.polyRoads?.setTaken(townSignSpots(track));
    this.people?.reset();
    this.sky?.reset();
  }

  /** Style réaliste : fontaines des villages (une erreur n'arrête jamais la boucle de rendu). */
  private updateVillageProps(focus: THREE.Vector3): void {
    const vp = this.villageProps;
    if (!vp || !focus || !Number.isFinite(focus.x) || !Number.isFinite(focus.z)) return;
    try {
      vp.update(focus);
    } catch (err) {
      if (!this.villagePropsFailed) console.error('Fontaines des villages :', err);
      this.villagePropsFailed = true;
    }
  }

  /** Style jeu vidéo : décor des abords (une erreur n'arrête jamais la boucle de rendu). */
  private updateLife(dt: number, focus: THREE.Vector3): void {
    const life = this.life;
    if (!life || !focus || !Number.isFinite(focus.x) || !Number.isFinite(focus.z)) return;
    const step = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.25) : 0;
    try {
      life.update(step, focus);
      if (life.version !== this.lifeVersion) {
        this.lifeVersion = life.version;
        this.soundSources.set('life:troupeaux', life.sources);
      }
      this.people?.update(step, focus);
      this.polyRoads?.update(focus);
      if (this.sky) {
        // pas d'oiseaux la nuit ; pas de papillons en hiver, la nuit ni sous la pluie
        const night = this.nightFactor();
        const w = this.env.state.weather;
        this.sky.birdsOn = night < 0.6 && w.rain < 0.6;
        this.sky.butterfliesOn = night < 0.3 && w.rain < 0.25 && this.env.state.season !== 'winter';
        this.sky.update(step, focus);
      }
    } catch (err) {
      if (!this.lifeFailed) console.error('Abords de la route :', err);
      this.lifeFailed = true;
    }
  }

  /**
   * Arbres et buissons plantés par la végétation dans un rectangle : (x, z, rayon du tronc et des basses
   * branches) à la suite, lus dans les matrices des instances (repère monde).
   */
  treesIn(minX: number, minZ: number, maxX: number, maxZ: number): number[] {
    const out: number[] = [];
    for (const o of this.vegetation.group.children) {
      const im = o as THREE.InstancedMesh;
      if (!im.isInstancedMesh || !im.count) continue;
      if (!im.boundingSphere) im.computeBoundingSphere();
      const bs = im.boundingSphere;
      if (bs && (bs.center.x + bs.radius < minX || bs.center.x - bs.radius > maxX || bs.center.z + bs.radius < minZ || bs.center.z - bs.radius > maxZ)) continue;
      const g = im.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      // le gabarit fait ~ hauteur / 2 de rayon : tronc et basses branches ≈ 35 % (3 m au plus)
      const base = Math.min(3, (g.boundingSphere?.radius ?? 4) * 0.35);
      const a = im.instanceMatrix.array;
      for (let i = 0; i < im.count; i++) {
        const k = i * 16;
        const x = a[k + 12] as number;
        const z = a[k + 14] as number;
        if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
        out.push(x, z, base * Math.hypot(a[k] as number, a[k + 1] as number, a[k + 2] as number));
      }
    }
    return out;
  }

  /** Revêtement sous (x, z) (route OSM la plus proche), mis en cache par émetteur. */
  private surfaceFor(id: string, x: number, z: number): { unpaved: boolean; dusty: boolean } {
    const c = this.surfaceCache.get(id);
    if (c && Math.hypot(c.x - x, c.z - z) < 8) return c;
    const s = surfaceUnder(this.terrain.getTile(...this.terrain.tileCoord(x, z)), x, z);
    const e = { x, z, unpaved: s?.unpaved ?? false, dusty: s?.dusty ?? false };
    this.surfaceCache.set(id, e);
    return e;
  }

  /** Chemin non revêtu sous (x, z). */
  isUnpavedAt(id: string, x: number, z: number): boolean {
    return this.forceUnpaved || this.surfaceFor(id, x, z).unpaved;
  }

  /** Terre, sable ou gravier sous (x, z) : seuls revêtements qui soulèvent de la poussière. */
  isDustyAt(id: string, x: number, z: number): boolean {
    return this.forceUnpaved || this.surfaceFor(id, x, z).dusty;
  }

  /**
   * Poussière derrière un vélo (ou un véhicule) qui roule sur un chemin non revêtu, par temps sec.
   * `id` : identifiant stable de l'émetteur ; (dx, dz) : direction de marche.
   */
  kickDust(id: string, x: number, y: number, z: number, dx: number, dz: number, speedMs: number, dt: number): void {
    if (this.env.state.weather.rain > 0.25 || !this.isDustyAt(id, x, z)) return;
    this.dust.emit(id, x, y, z, dx, dz, speedMs, dt);
  }

  /** Rugosité du roulement pour le son (0,15 sur l'asphalte, 0,6 sur un chemin). */
  rollingRoughness(x: number, z: number): number {
    return this.isUnpavedAt('rolling', x, z) ? 0.6 : 0.15;
  }

  /** 0 = plein jour, 1 = nuit noire (élévation du soleil). */
  nightFactor(): number {
    const el = this.env.sky.sunPosition.value.y;
    return Math.min(1, Math.max(0, (0.06 - el) / 0.16));
  }

  dispose(): void {
    setCurrentRoadHeight(null);
    this.disposed = true;
    if (this.horizon) {
      this.scene.remove(this.horizon.mesh);
      this.horizon.dispose();
    }
    this.terrain.disposeAll();
    this.env.dispose();
    this.road.mesh.geometry.dispose();
    this.scene.remove(this.network.lampLights.group);
    this.scene.remove(this.snow.mesh, this.leaves.mesh, this.smoke.mesh);
    this.christmas?.dispose();
    this.scene.remove(this.terrain.group, this.road.mesh, this.vegetation.group, this.buildings.group, this.network.group, this.grass.mesh, this.rain.mesh, this.water.group, this.railways.group, this.dust.sprite);
    if (this.life) {
      this.scene.remove(this.life.group);
      this.life.dispose();
    }
    if (this.polyRoads) {
      this.scene.remove(this.polyRoads.group);
      this.polyRoads.dispose();
    }
    if (this.people) {
      this.scene.remove(this.people.group);
      this.people.dispose();
    }
    if (this.sky) {
      this.scene.remove(this.sky.group);
      this.sky.dispose();
    }
    if (this.villageProps) {
      this.scene.remove(this.villageProps.group);
      this.villageProps.dispose();
    }
    void this.track;
  }
}

/**
 * Groupe de décor fixe : ses objets ne sont jamais déplacés après leur ajout. À l'ajout, leurs matrices
 * sont calculées une fois et figées (`matrixAutoUpdate = false`) : three.js ne les recompose plus à chaque
 * image (les blocs de végétation, plus de mille, coûtaient une bonne part du temps d'image).
 * Les instances (arbres, wagons) restent mobiles : elles vivent dans les attributs, pas dans la matrice.
 */
export function freezeStatic(group: THREE.Object3D): void {
  group.updateMatrixWorld(true);
  group.matrixAutoUpdate = false;
  const add = group.add.bind(group);
  group.add = (...objects: THREE.Object3D[]) => {
    add(...objects);
    for (const o of objects) {
      o.traverse((c) => {
        c.updateMatrix();
        c.matrixAutoUpdate = false;
      });
      o.updateMatrixWorld(true);
    }
    return group;
  };
}

/** Densités du décor des abords (style jeu vidéo) selon la qualité graphique. */
/** Panneaux d'entrée posés par l'itinéraire (signs.ts, 40 m avant chaque lieu). */
function townSignSpots(track: RouteTrack): Array<{ x: number; z: number }> {
  return (track.route.landmarks ?? []).map((lm) => {
    const p = track.positionAt(lm.d - 40, 0);
    return { x: p.x, z: p.z };
  });
}

function lifeDensity(q: QualitySettings): LifeDensity {
  return { props: q.propDensity, people: (q.trafficDensity + q.crowdDensity) / 2 };
}

/** Fait avancer `steps` (s'il s'agit d'un itérateur) tant que `alive()` reste vrai. */
function* whileAlive(steps: unknown, alive: () => boolean): Generator<void> {
  const it = steps as Iterator<unknown> | undefined;
  if (!it || typeof it.next !== 'function') return;
  while (alive()) {
    if (it.next().done) return;
    yield;
  }
}
