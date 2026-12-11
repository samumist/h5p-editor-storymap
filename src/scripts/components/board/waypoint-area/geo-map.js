import L from 'leaflet';
import MiniMap from 'leaflet-minimap';
import { geocoder, geocoders } from 'leaflet-control-geocoder';
import MARKER_SVG from '@assets/marker.svg?inline';
import { isUsingMouse } from '@services/h5p-util.js';
import Util from '@services/util.js';
import Waypoint from '@models/waypoint.js';

import 'leaflet/dist/leaflet.css';
import 'leaflet-control-geocoder/dist/Control.Geocoder.css';
import './geo-map.scss';

/** @constant {object} MODES Map modes. */
export const MODES = { VIEW: 0, ADD_PIN: 1 };

/** @constant {object} MARKER_ICON Marker icon.*/
const MARKER_ICON = L.divIcon({
  html: MARKER_SVG,
  // eslint-disable-next-line
  iconSize: [30, 45],
  // eslint-disable-next-line
  iconAnchor: [15, 45],
  // eslint-disable-next-line
  popupAnchor: [0, -40.5],
  // eslint-disable-next-line
  tooltipAnchor: [0, -39]
});

/** @constant {string} OSM_ATTRIBUTION OpenStreetMap contributors attribution snippet. */
const OSM_ATTRIBUTION =
  // eslint-disable-next-line max-len
  '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';

/**
 * Build a map service entry. Reduces repetition for the common urlTemplate +
 * attribution pattern.
 * @param {object} entry Service entry details.
 * @param {string} entry.urlTemplate Leaflet tile URL template.
 * @param {string} entry.attribution Attribution HTML shown in the map corner.
 * @param {number} [entry.maxZoom] Maximum supported zoom level.
 * @returns {{urlTemplate: string, options: object}} Normalized service entry.
 */
const buildMapService = ({ urlTemplate, attribution, maxZoom }) => {
  const options = { attribution };
  if (typeof maxZoom === 'number') {
    options.maxZoom = maxZoom;
  }
  return { urlTemplate, options };
};

/** @constant {object} MAP_SERVICES Map services keyed by the semantics option value. */
const MAP_SERVICES = {
  cartoDB: buildMapService({
    urlTemplate:
      // eslint-disable-next-line max-len
      'https://cartodb-basemaps-{s}.global.ssl.fastly.net/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png',
    attribution:
      // eslint-disable-next-line max-len
      `${OSM_ATTRIBUTION} &copy; <a href="http://cartodb.com/attributions">CartoDB</a>`,
  }),
  esriNATGeoWorldMap: buildMapService({
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}',
    attribution:
      // eslint-disable-next-line max-len
      '&copy; Esri, USGS &mdash; Esri, TomTom, FAO, NOAA, USGS &mdash; National Geographic, Esri, Garmin, HERE, UNEP-WCMC, USGS, NASA, ESA, METI, NRCAN, GEBCO, NOAA, increment P Corp.',
    maxZoom: 12,
  }),
  esriWorldPhysicalMap: buildMapService({
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Physical_Map/MapServer/tile/{z}/{y}/{x}',
    attribution:
      // eslint-disable-next-line max-len
      '&copy; Esri, USGS &mdash; Esri, TomTom, FAO, NOAA, USGS &mdash; US National Park Service',
    maxZoom: 8,
  }),
  esriWorldTopoMap: buildMapService({
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution:
      // eslint-disable-next-line max-len
      '&copy; Esri, NLS, NMA, USGS &mdash; Source: Esri, TomTom, Garmin, METI/NASA, USGS | Esri, HERE, Garmin, USGS, METI/NASA, NGA',
  }),
  esriWorldImagery: buildMapService({
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution:
      // eslint-disable-next-line max-len
      '&copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
    maxZoom: 19,
  }),
  openStreetMap: buildMapService({
    urlTemplate: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: OSM_ATTRIBUTION,
  }),
  openTopoMap: buildMapService({
    urlTemplate: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution:
      // eslint-disable-next-line max-len
      `${OSM_ATTRIBUTION}, SRTM | &copy; <a href="http://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">(CC BY-SA 3.0)</a>)`,
    maxZoom: 17,
  }),
  // Amap (高德地图) tile services for users in mainland China.
  // style=6 is the vector basemap (with road network and labels).
  // style=8 is the satellite imagery layer. style=7 is another vector layer
  // without road network, which we deliberately do not expose.
  // Tiles are served in GCJ-02 coordinates, so user-supplied waypoints need
  // to be converted from WGS-84 to align correctly.
  amap: buildMapService({
    urlTemplate:
      'https://webst01.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
    attribution: '&copy; <a href="https://www.amap.com/">高德地图</a>',
    maxZoom: 18,
  }),
  amapSatellite: buildMapService({
    urlTemplate:
      'https://webst01.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}',
    attribution: '&copy; <a href="https://www.amap.com/">高德地图</a>',
    maxZoom: 18,
  }),
};

/** @constant {number} DEFAULT_ZOOM_LEVEL Default zoom level. */
const DEFAULT_ZOOM_LEVEL = 13;

/** @constant {number} MAX_ABSOLUTE_LATITUDE Maximum absolute latitude. */
const MAX_ABSOLUTE_LATITUDE = 90;

/** @constant {number} MAX_ABSOLUTE_LONGITUDE Maximum absolute longitude. */
const MAX_ABSOLUTE_LONGITUDE = 180;

/** @constant {number[]} DEFAULT_COORDINATES Default coordinates (Beijing, China). */
// eslint-disable-next-line
const DEFAULT_COORDINATES = [39.91848141642785, 116.3969921072894];

export default class GeoMap {
  /**
   * @class
   * @param {object} params Parameters.
   * @param {object} callbacks Callback functions.
   * @param {function} callbacks.onWaypointAdded Called when a waypoint is added.
   * @param {function} callbacks.showFormDialog Called to show the form dialog.
   * @param {function} callbacks.onWaypointFocusBlur Called when a waypoint is focused or blurred.
   * @param {function} callbacks.onChanged Called when the state changes.
   */
  constructor(params = {}, callbacks = {}) {
    this.params = Util.extend({}, params);

    this.callbacks = Util.extend({
      onWaypointAdded: () => {},
      showFormDialog: () => {},
      onWaypointFocusBlur: () => {},
      onChanged: () => {},
    }, callbacks);

    this.waypoints = [];
    this.paths = [];

    this.buildDOM();
    this.buildMap();
    this.addSearchControl();
    this.rebuildWaypoints();

    if (this.waypoints.length > 0) {
      this.centerOnWaypoint(this.waypoints[0].getId());
    }
  }

  /**
   * Build DOM elements for the map.
   */
  buildDOM() {
    this.dom = document.createElement('div');
    this.dom.className = 'geo-map';
  }

  /**
   * Build the map.
   */
  buildMap() {
    // Disable the default attribution control. Leaflet hardcodes a small
    // Ukrainian flag SVG (variable literally named `ukrainianFlag` in the
    // source) as the prefix of its attribution control, which is unwanted
    // for a Chinese context. We add a custom attribution control below
    // with prefix: false so the "© 高德地图" data attribution still
    // shows but the flag does not.
    this.map = L.map(this.dom, {
      attributionControl: false,
    }).setView(DEFAULT_COORDINATES, this.params.zoomLevelDefault ?? DEFAULT_ZOOM_LEVEL);

    L.control.attribution({ prefix: false }).addTo(this.map);

    this.map.on('click', (event) => {
      this.putWaypointOnMap(event);
    });

    this.dom.append(this.map);
    this.overrideLeafletZoomButtons();
  }

  /**
   * Add search control to the map.
   */
  addSearchControl() {
    // Use Photon (Komoot's OSM-based geocoder) instead of Nominatim because
    // Nominatim's usage policy explicitly forbids client-side autocomplete
    // (its suggest() throws SuggestUnsupportedError), which makes the search
    // box appear to do nothing while the user types. Photon supports
    // suggest() out of the box and returns Chinese place names correctly.
    // Note: leaflet-control-geocoder v42 is ESM only, so the named exports
    // `geocoder` / `geocoders` are used.
    const photon = geocoders.photon();

    // Photon takes the map center as location bias and answers with HTTP 400
    // for out-of-range coordinates. Such a center can happen with legacy
    // content, so drop the bias instead of losing search altogether.
    const withoutInvalidBias = (context) => {
      const center = context?.map?.getCenter?.();
      if (!center || typeof center.lat !== 'number' || typeof center.lng !== 'number') {
        return context;
      }

      if (Math.abs(center.lat) > MAX_ABSOLUTE_LATITUDE ||
        Math.abs(center.lng) > MAX_ABSOLUTE_LONGITUDE) {
        return { ...context, map: undefined };
      }

      return context;
    };

    const geoCoder = geocoder({
      defaultMarkGeocode: false,
      geocoder: {
        geocode: (query, context) => photon.geocode(query, withoutInvalidBias(context)),
        suggest: (query, context) => photon.suggest(query, withoutInvalidBias(context)),
      },
      queryMinLength: 1,
      suggestMinLength: 1,
    });

    geoCoder.on('markgeocode', (event) => {
      this.map.panTo(event.geocode.center);
    });

    geoCoder.addTo(this.map);
  }

  /**
   * Handle map click.
   * @param {MouseEvent} event Event.
   */
  putWaypointOnMap(event) {
    if (this.mode !== MODES.ADD_PIN) {
      return;
    }

    const waypoint = this.addWaypoint({
      id: H5P.createUUID(),
      latitude: event.latlng.lat,
      longitude: event.latlng.lng,
    });

    if (!waypoint) {
      return;
    }

    this.removeAllPaths();
    this.connectMarkersWithPaths();

    this.callbacks.onWaypointAdded(waypoint);
    this.callbacks.showFormDialog(waypoint, 'add');
  }

  /**
   * Add a waypoint to the map.
   * @param {object} params Parameters for the waypoint.
   * @returns {Waypoint|null|undefined} The created waypoint or null if not created.
   */
  addWaypoint(params = {}) {
    if (this.mode !== MODES.ADD_PIN) {
      return;
    }

    // Wrap coordinates: content created before longitudes were normalized may
    // hold values outside [-180, 180] (Leaflet's unwrapped longitude), which
    // breaks location-aware services. Wrapping here also lets such legacy
    // content be corrected simply by saving it again.
    const latLng = L.latLng(params.latitude, params.longitude).wrap();

    const marker = L.marker([latLng.lat, latLng.lng], { icon: MARKER_ICON, draggable: true });
    marker.addTo(this.map);

    const waypoint = new Waypoint(
      {
        globals: this.params.globals,
        dictionary: this.params.dictionary,
        marker: marker,
        waypointParams: {
          id: params.id || H5P.createUUID(),
          latitude: latLng.lat,
          longitude: latLng.lng,
          title: params.title,
          contents: params.contents || [],
        },
        waypointFields: this.params.waypointFields,
      },
      {
        onFocusBlur: (id, state) => {
          this.callbacks.onWaypointFocusBlur(id, state);
        },
      },
    );

    waypoint.updateMarkerAriaLabel();

    this.waypoints.push(waypoint);

    const markerDOM = marker.getElement();
    H5P.Tooltip?.(markerDOM, { position: 'bottom' });

    markerDOM.addEventListener('focus', (event) => {
      // Prevent map from panning when trying to double click with mouse
      if (!isUsingMouse('.h5peditor-storymap', undefined)) {
        this.centerOnWaypoint(waypoint.getId());
      }
    });

    marker.on('drag', () => {
      this.connectMarkersWithPaths();
      this.callbacks.onChanged();
    });

    marker.on('keydown', (event) => {
      if (event.originalEvent.key === 'Enter' || event.originalEvent.key === ' ') {
        this.callbacks.showFormDialog(waypoint, 'edit');
      }
    });

    marker.on('dblclick', (event) => {
      L.DomEvent.stopPropagation(event);
      this.callbacks.showFormDialog(waypoint, 'edit');
    });

    this.callbacks.onChanged({ waypoints: this.getWaypointsParams() });

    return waypoint;
  }

  /**
   * Connect markers with paths.
   */
  connectMarkersWithPaths() {
    this.removeAllPaths();

    for (let i = 0; i < this.waypoints.length; i++) {
      if (i === 0) {
        continue;
      }

      this.addPath(this.waypoints[i - 1].getMarker().getLatLng(), this.waypoints[i].getMarker().getLatLng());
    }
  }

  /**
   * Remove all paths.
   */
  removeAllPaths() {
    this.paths.forEach((path) => {
      this.removePath(path);
    });
  }

  /**
   * Remove path from the map and internal list.
   * @param {L.Polyline} path Path to remove.
   */
  removePath(path) {
    this.map.removeLayer(path);
    this.paths = this.paths.filter((p) => p !== path);
  }

  /**
   * Add path between two points.
   * @param {L.LatLng} latLng1 First point.
   * @param {L.LatLng} latLng2 Second point.
   */
  addPath(latLng1, latLng2) {
    const path = L.polyline([latLng1, latLng2]);
    path.addTo(this.map);
    this.paths.push(path);
  }

  /**
   * Get waypoint parameters.
   * @returns {object} Array of waypoint parameters.
   */
  getWaypointsParams() {
    return this.waypoints.map((waypoint) => waypoint.getParams());
  }

  /**
   * Override leaflet's zoom buttons to make translatable.
   */
  overrideLeafletZoomButtons() {
    const zoomInButton = this.dom.querySelector('.leaflet-control-zoom-in');
    zoomInButton.setAttribute('aria-label', this.params.dictionary.get('a11y.buttonZoomIn'));
    zoomInButton.removeAttribute('title');
    H5P.Tooltip?.(zoomInButton, { position: 'right' });

    const zoomOutButton = this.dom.querySelector('.leaflet-control-zoom-out');
    zoomOutButton.setAttribute('aria-label', this.params.dictionary.get('a11y.buttonZoomOut'));
    zoomOutButton.removeAttribute('title');
    H5P.Tooltip?.(zoomOutButton, { position: 'right' });
  }

  /**
   * Rebuild waypoints from saved parameters.
   */
  rebuildWaypoints() {
    this.mode = MODES.ADD_PIN;
    this.params.waypoints.forEach((waypointParams) => {
      const restoredWaypoint = this.addWaypoint(waypointParams);
      if (restoredWaypoint) {
        this.callbacks.onWaypointAdded(restoredWaypoint);
      }
    });
    this.mode = MODES.VIEW;

    this.connectMarkersWithPaths();
  }

  /**
   * Center the map on waypoint with a certain ID.
   * @param {string} id ID of the waypoint to center on.
   */
  centerOnWaypoint(id) {
    const waypoint = this.getWaypointById(id);
    if (!waypoint) {
      return;
    }

    this.map.panTo(waypoint.getMarker().getLatLng());
  }

  /**
   * Get waypoint by ID.
   * @param {string} id ID of the waypoint to get.
   * @returns {object|null} Waypoint object or null if not found.
   */
  getWaypointById(id) {
    return this.waypoints.find((waypoint) => waypoint.getId() === id);
  }

  /**
   * Change order of waypoints.
   * @param {number} sourceIndex Index of waypoint to move.
   * @param {number} targetIndex Index to move waypoint to.
   */
  changeWaypointOrder(sourceIndex, targetIndex) {
    [this.waypoints[sourceIndex], this.waypoints[targetIndex]] =
      [this.waypoints[targetIndex], this.waypoints[sourceIndex]];

    this.connectMarkersWithPaths();
  }

  /**
   * Get the DOM element of the map.
   * @returns {HTMLElement} The DOM element of the map.
   */
  getDOM() {
    return this.dom;
  }

  /**
   * Remove waypoint.
   * @param {Waypoint} waypoint Waypoint to remove.
   */
  removeWaypoint(waypoint) {
    if (!waypoint || !(waypoint instanceof Waypoint)) {
      return;
    }

    this.map.removeLayer(waypoint.getMarker());
    this.waypoints = this.waypoints.filter((w) => w !== waypoint);

    this.connectMarkersWithPaths();

    this.callbacks.onChanged({ waypoints: this.getWaypointsParams() });
  }

  /**
   * Set map style.
   * @param {object|string} mapStyle Map style as `{ value: string, label: string }`
   *   (H5P semantics select option) or as the bare style value string.
   */
  setMapStyle(mapStyle) {
    const mapStyleValue = (typeof mapStyle === 'object' && mapStyle !== null)
      ? mapStyle.value
      : mapStyle;

    if (!MAP_SERVICES[mapStyleValue]) {
      return;
    }

    const mapServiceData = MAP_SERVICES[mapStyleValue];

    if (this.tileLayer) {
      this.map.removeLayer(this.tileLayer);
    }

    this.tileLayer = L.tileLayer(mapServiceData.urlTemplate, mapServiceData.options);
    this.tileLayer.addTo(this.map);

    if (this.miniMapLayer) {
      this.map.removeLayer(this.miniMapLayer);
      this.dom.querySelector('.leaflet-control-minimap')?.remove(); // Removing layer fails (?)
    }

    this.miniMapLayer = new L.TileLayer(mapServiceData.urlTemplate, mapServiceData.options);
    this.miniMap = new MiniMap(this.miniMapLayer, {
      height: '', // Allows to use CSS without restriction to px and without !important
      width: '', // Allows to use CSS without restriction to px and without !important
      position: 'bottomleft',
    });

    this.miniMap.addTo(this.map);

    if (this.miniMapVisible === undefined) {
      this.toggleMiniMapVisibility(false);
    }
  }

  /**
   * Toggle focus of waypoint.
   * @param {string} id ID of the waypoint to toggle focus for.
   * @param {boolean} state True to focus the waypoint, false to blur.
   */
  toggleFocusOfWaypoint(id, state) {
    const waypoint = this.getWaypointById(id);
    if (!waypoint) {
      return;
    }

    waypoint.toggleFocus(state);
  }

  /**
   * Toggle mini map visibility.
   * @param {boolean} state True to show mini map, false to hide.
   */
  toggleMiniMapVisibility(state) {
    this.miniMapVisible = (typeof state === 'boolean') ? state : !this.miniMapVisible;

    this.dom.querySelector('.leaflet-control-minimap')?.classList.toggle('visibility-hidden', !this.miniMapVisible);
  }

  /**
   * Toggle map interaction mode.
   * @param {number} mode Mode to set.
   */
  toggleMode(mode) {
    if (mode) {
      if (!Object.values(MODES).includes(mode)) {
        return;
      }
      this.mode = mode;
    }
    else {
      if (this.mode === MODES.VIEW) {
        this.mode = MODES.ADD_PIN;
      }
      else {
        this.mode = MODES.VIEW;
      }
    }

    this.dom.classList.toggle('add-pin-mode', this.mode === MODES.ADD_PIN);
  }

  /**
   * Toggle path visibility.
   * @param {boolean} showPaths True to show paths.
   */
  togglePathVisibility(showPaths) {
    if (showPaths) {
      this.dom.style.setProperty('--path-color', 'var(--path-color-active)');
      this.dom.style.setProperty('--path-stroke-dash', 'var(--path-stroke-dash-active)');
    }
    else {
      this.dom.style.setProperty('--path-color', 'var(--path-color-inactive)');
      this.dom.style.setProperty('--path-stroke-dash', 'var(--path-stroke-dash-inactive)');
    }
  }

  /**
   * Get current zoom level of the map.
   * @returns {number} Zoom level.
   */
  getZoomLevel() {
    return this.map.getZoom();
  }
}
