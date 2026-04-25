// ============================================================
//  EV Charger Locator — Professional Google Maps Experience
//  Real-world data from OpenChargeMap + Overpass API
// ============================================================

// Check authentication immediately
if (typeof isAuthenticated !== 'undefined' && !isAuthenticated()) {
  window.location.replace('login.html');
}

let map;
let markersLayer;
let chargersData = [];
let routingControl = null;
let userLocation = null;
let userMarker = null;
let carMarker = null;
let selectedCharger = null;
let galleryIndex = 0;
let currentMode = 'normal'; // 'normal' | 'directions' | 'navigation'
let routeSteps = [];
let currentStepIndex = 0;
let navWatchId = null;
let pendingAutoStart = false;
let allModeRoutes = {}; // { driving: {...}, walking: {...}, cycling: {...} }
let activeMode = 'driving';

// APIs
const OCM_API = 'https://api.openchargemap.io/v3/poi/';
const API = "https://bg9r4edt9a.execute-api.us-east-1.amazonaws.com/getCharger";

fetch(`${API}/getCharger`)
  .then(res => res.json())
  .then(data => console.log(data));

// Station images
const stationImages = [
  'https://images.unsplash.com/photo-1593941707882-a5bba14938cb?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1647166545674-ce28ce93bdca?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1558618666-fcd25c85f82e?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1615744455875-7ad410758be3?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1601004890684-d8cbf643f5f2?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1617886903355-9354ca3fffa5?auto=format&fit=crop&w=600&q=80'
];

// Maneuver icons mapping
const maneuverIcons = {
  'turn-left': 'fa-arrow-left',
  'turn-right': 'fa-arrow-right',
  'sharp-left': 'fa-arrow-left',
  'sharp-right': 'fa-arrow-right',
  'slight-left': 'fa-arrow-left',
  'slight-right': 'fa-arrow-right',
  'straight': 'fa-arrow-up',
  'uturn': 'fa-undo',
  'roundabout': 'fa-sync-alt',
  'rotary': 'fa-sync-alt',
  'merge': 'fa-compress-arrows-alt',
  'fork': 'fa-code-branch',
  'depart': 'fa-play',
  'arrive': 'fa-flag-checkered'
};

// ============= DOM ELEMENTS =============
const $ = (id) => document.getElementById(id);
const searchInput = $('searchInput');
const sidePanel = $('sidePanel');
const loadingOverlay = $('loadingOverlay');
const loadingText = $('loadingText');
const normalUI = $('normalUI');
const directionsUI = $('directionsUI');
const navUI = $('navUI');
const chips = document.querySelectorAll('.chip[data-filter]');

// ============= INITIALIZATION =============
window.onload = function () {
  // Sidebar profile & logout buttons
  document.getElementById('profileSidebarBtn').addEventListener('click', () => {
    window.location.href = 'profile.html';
  });
  
  document.getElementById('logoutSidebarBtn').addEventListener('click', () => {
    if (confirm('Are you sure you want to logout?')) {
      logout();
    }
  });

  // Taskbar buttons functionality
  document.getElementById('navSavedBtn')?.addEventListener('click', () => {
    window.location.href = 'profile.html?tab=history'; // Taking them to history/saved area
  });

  document.getElementById('navRecentsBtn')?.addEventListener('click', () => {
    window.location.href = 'profile.html?tab=history';
  });

  // Global 360 Modal Setup
  setupGlobalStreetViewModal();

  // Update profile avatar if user is logged in
  if (currentUser && currentUser.avatar) {
    const profileAvatar = document.querySelector('.profile-avatar');
    if (profileAvatar) {
      profileAvatar.src = currentUser.avatar;
      profileAvatar.style.cursor = 'pointer';
      profileAvatar.addEventListener('click', () => {
        window.location.href = 'profile.html';
      });
    }
  }

  map = L.map('map', {
    zoomControl: false,
    attributionControl: false
  }).setView([12.9716, 77.5946], 13);

  window.baseTileLayers = {
    map: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
      subdomains: ['a', 'b', 'c']
    }),
    satellite: L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      attribution: '© Google',
      maxZoom: 21,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
    }),
    terrain: L.tileLayer('https://stamen-tiles.a.ssl.fastly.net/terrain/{z}/{x}/{y}.jpg', {
      attribution: 'Map tiles by Stamen Design, CC BY 3.0 — Map data © OpenStreetMap contributors',
      maxZoom: 18,
      subdomains: ['a', 'b', 'c', 'd']
    })
  };

  window.overlayTileLayers = {
    traffic: L.tileLayer('https://{s}.google.com/vt/lyrs=m@221097413,traffic&x={x}&y={y}&z={z}', {
      attribution: 'Traffic overlay',
      maxZoom: 21,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      opacity: 0.8
    }),
    transit: L.tileLayer('https://{s}.google.com/vt/lyrs=m@221097413,transit&x={x}&y={y}&z={z}', {
      attribution: 'Transit overlay',
      maxZoom: 21,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      opacity: 0.8
    }),
    biking: L.tileLayer('https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png', {
      attribution: 'Biking overlay',
      maxZoom: 18,
      opacity: 0.8
    })
  };

  window.mainTileLayer = window.baseTileLayers.map.addTo(map);
  let currentMapLayer = 'map';
  const activeOverlays = { traffic: false, transit: false, biking: false };

  markersLayer = L.layerGroup().addTo(map);

  // Zoom controls
  $('zoomInBtn').addEventListener('click', () => map.zoomIn());
  $('zoomOutBtn').addEventListener('click', () => map.zoomOut());

  // Location button
  $('currentLocationBtn').addEventListener('click', () => {
    showLoading('Finding chargers near you...');
    detectUserLocation(true);
  });

  // Search
  searchInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') searchLocation(); });
  $('searchBtn').addEventListener('click', searchLocation);

  // Close panel
  map.on('click', () => {
    if (currentMode === 'normal') sidePanel.classList.remove('open');
  });
  $('closePanelBtn').addEventListener('click', () => sidePanel.classList.remove('open'));

  // Station panel: Directions button → opens directions mode
  $('directionsBtn').addEventListener('click', () => {
    if (selectedCharger) enterDirectionsMode(selectedCharger);
  });

  // Station panel: Start button → straight to in-app navigation
  $('startNavBtn').addEventListener('click', () => {
    if (selectedCharger) {
      enterDirectionsMode(selectedCharger);
      // Wait for route calculation then auto-start
      pendingAutoStart = true;
    }
  });

  // Directions UI buttons
  $('dirBackBtn').addEventListener('click', exitDirectionsMode);
  $('startNavInApp').addEventListener('click', startNavigation);

  // Navigation UI buttons
  $('navCloseBtn').addEventListener('click', exitNavigation);
  $('navStopBtn').addEventListener('click', exitNavigation);

  // Gallery
  $('galleryPrev').addEventListener('click', () => slideGallery(-1));
  $('galleryNext').addEventListener('click', () => slideGallery(1));

  // Travel mode tabs
  document.querySelectorAll('.travel-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.travel-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const mode = tab.dataset.mode;
      switchActiveMode(mode);
    });
  });

  // Mode comparison cards
  document.querySelectorAll('.mode-card').forEach(card => {
    card.addEventListener('click', () => {
      const mode = card.dataset.mode;
      // Sync the tab
      document.querySelectorAll('.travel-tab').forEach(t => t.classList.toggle('active', t.dataset.mode === mode));
      switchActiveMode(mode);
    });
  });

  // Filter chips
  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      const filter = chip.getAttribute('data-filter');
      if (filter === 'near-me') {
        showLoading('Finding chargers near you...');
        detectUserLocation(true);
        return;
      }
      chip.classList.toggle('active');
      applyFilters();
      renderResults();
    });
  });

  // Results refresh button
  $('refreshResultsBtn')?.addEventListener('click', () => {
    showLoading('Refreshing EV stations...');
    fetchChargersAtMapCenter();
  });

  // 360 Degree Street View Toggle
  $('btn360').addEventListener('click', () => {
    // Start loading animation
    const container = $('streetViewContainer');
    container.classList.remove('hidden');
    $('galleryContainer').style.display = 'none';
    // Add fade-in effect
    container.style.opacity = '0';
    setTimeout(() => {
      container.style.opacity = '1';
      container.style.transition = 'opacity 0.3s ease-in';
    }, 10);
  });
  
  $('btn360Close').addEventListener('click', () => {
    // Fade out Street View
    const container = $('streetViewContainer');
    container.style.transition = 'opacity 0.2s ease-out';
    container.style.opacity = '0';
    setTimeout(() => {
      container.classList.add('hidden');
      $('galleryContainer').style.display = 'block';
      container.style.opacity = '1';
    }, 200);
  });

  // Map Layer Toggle (Expanded UI)
  function setMapLayer(layer) {
    if (layer === currentMapLayer) return;
    // Remove previous base layer cleanly
    if (window.mainTileLayer) map.removeLayer(window.mainTileLayer);
    window.mainTileLayer = window.baseTileLayers[layer] || window.baseTileLayers.map;
    window.mainTileLayer.addTo(map);
    currentMapLayer = layer;

    const baseOptionIds = ['optMap', 'optSat', 'optTerrain'];
    baseOptionIds.forEach(id => {
      const el = $(id);
      if (el) el.classList.toggle('active', el.dataset.layer === layer);
    });

    const primaryImg = $('primaryLayerImg');
    const primaryText = $('primaryLayerText');
    primaryImg.className = `layer-preview-img ${layer}-preview`;
    primaryText.textContent = layer === 'satellite' ? 'Satellite' : layer === 'terrain' ? 'Terrain' : 'Map';
  }

  function toggleMapOverlay(layer) {
    const option = $(`opt${layer.charAt(0).toUpperCase() + layer.slice(1)}`);
    if (!window.overlayTileLayers[layer]) return;

    activeOverlays[layer] = !activeOverlays[layer];
    option?.classList.toggle('active', activeOverlays[layer]);
    if (activeOverlays[layer]) {
      window.overlayTileLayers[layer].addTo(map);
    } else {
      map.removeLayer(window.overlayTileLayers[layer]);
    }
  }

  document.querySelectorAll('.layer-option').forEach(option => {
    option.addEventListener('click', () => {
      const action = option.dataset.action;
      const layer = option.dataset.layer;
      if (action === 'base') {
        setMapLayer(layer);
      } else if (action === 'overlay') {
        toggleMapOverlay(layer);
      } else if (action === 'more') {
        alert('More map options are coming soon.');
      }
    });
  });

  // Auto-refetch on map move
  map.on('moveend', debounce(() => {
    if (currentMode === 'normal' && !routingControl) {
      fetchChargersAtMapCenter();
    }
  }, 1500));

  // Boot
  showLoading('Detecting your location...');
  detectUserLocation(true);
};

// ============= MODE SWITCHING =============
function setMode(mode) {
  currentMode = mode;
  normalUI.style.display = mode === 'normal' ? '' : 'none';
  $('stationCount').style.display = mode === 'normal' ? '' : 'none';
  $('bottomControls').style.display = mode === 'navigation' ? 'none' : '';

  if (mode === 'directions') {
    directionsUI.classList.remove('hidden');
    navUI.classList.add('hidden');
    sidePanel.classList.remove('open');
  } else if (mode === 'navigation') {
    directionsUI.classList.add('hidden');
    navUI.classList.remove('hidden');
    sidePanel.classList.remove('open');
  } else {
    directionsUI.classList.add('hidden');
    navUI.classList.add('hidden');
  }
}

// ============= LOCATION =============
function detectUserLocation(centerAndFetch = false) {
  if (!navigator.geolocation) {
    loadingText.textContent = 'Loading default area...';
    fetchChargersAtLocation(12.9716, 77.5946, 20);
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      userLocation = [pos.coords.latitude, pos.coords.longitude];
      placeUserMarker();

      if (centerAndFetch) {
        map.setView(userLocation, 16);
        loadingText.textContent = 'Fetching nearby petrol bunk EV chargers...';
        fetchChargersAtLocation(userLocation[0], userLocation[1], 20);
      }
    },
    () => {
      loadingText.textContent = 'Loading default area...';
      fetchChargersAtLocation(12.9716, 77.5946, 25);
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function placeUserMarker() {
  if (userMarker) map.removeLayer(userMarker);
  const icon = L.divIcon({
    className: 'user-marker-pulse',
    html: '<div class="user-pulse"></div><div class="user-dot" title="Drag to adjust your exact location"></div>',
    iconSize: [40, 40], iconAnchor: [20, 20]
  });
  
  function getPopupContent(lat, lng) {
    return `<div style="font-family:Roboto,sans-serif;min-width:180px;text-align:center;">
      <strong style="font-size:14px;color:#202124;">Placed Location</strong><br>
      <span style="font-size:11px;color:#5f6368;display:block;margin-top:2px;">(Drag dot to adjust)</span>
      <button onclick="openGlobalStreetView(${lat}, ${lng})" style="margin-top:10px;width:100%;background:#1a73e8;color:white;border:none;padding:8px;border-radius:16px;cursor:pointer;font-weight:500;font-size:12px;display:flex;align-items:center;justify-content:center;gap:6px;">
        <i class="fas fa-street-view"></i> View 360°
      </button>
    </div>`;
  }

  userMarker = L.marker(userLocation, { 
    icon, 
    zIndexOffset: 1000,
    draggable: true // Allow user to pinpoint exact location
  }).addTo(map).bindPopup(getPopupContent(userLocation[0], userLocation[1]));
  
  // When user finishes dragging the blue dot
  userMarker.on('dragend', (e) => {
    const pos = e.target.getLatLng();
    userLocation = [pos.lat, pos.lng];
    
    userMarker.setPopupContent(getPopupContent(userLocation[0], userLocation[1]));
    
    // Show loading state and fetch new data based on manual position
    showLoading('Updating your adjusted location...');
    map.setView(userLocation);
    fetchChargersAtLocation(userLocation[0], userLocation[1], 20);
  });
}

function placeCarMarker(lat, lng, heading = 0) {
  if (carMarker) map.removeLayer(carMarker);
  const icon = L.divIcon({
    className: 'car-marker-icon',
    html: `<div class="car-icon" style="transform: rotate(${heading}deg);"><svg viewBox="0 0 24 24" width="32" height="32" fill="#1a73e8" stroke="white" stroke-width="0.5"><path d="M18 8h-1V6c0-.55-.45-1-1-1H8c-.55 0-1 .45-1 1v2H6c-2.76 0-5 2.24-5 5v7c0 1.1.9 2 2 2h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c1.1 0 2-.9 2-2v-7c0-2.76-2.24-5-5-5zm-1-2v2H9V6h8zm1 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm-12 0c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/></svg></div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    className: ''
  });
  
  carMarker = L.marker([lat, lng], { icon, zIndexOffset: 500 }).addTo(map);
}

// Global Street View Modal function mapped to window
window.openGlobalStreetView = function(lat, lng) {
  const modal = document.getElementById('globalStreetViewModal');
  const iframe = document.getElementById('globalStreetViewIframe');
  if (modal && iframe) {
    iframe.src = `https://maps.google.com/maps?q=&layer=c&cbll=${lat},${lng}&cbp=11,0,0,0,0&output=svembed`;
    modal.style.display = 'flex';
    setTimeout(() => modal.style.opacity = '1', 10);
  }
};

function setupGlobalStreetViewModal() {
  if (document.getElementById('globalStreetViewModal')) return;
  const modalHTML = `
    <div id="globalStreetViewModal" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 9999; opacity: 0; transition: opacity 0.3s; flex-direction: column;">
      <div style="padding: 16px 24px; background: #202124; display: flex; justify-content: space-between; align-items: center; color: white;">
        <div style="font-size: 16px; font-weight: 500; display: flex; align-items: center; gap: 8px;">
          <i class="fas fa-street-view"></i> 360° Location View
        </div>
        <button onclick="document.getElementById('globalStreetViewModal').style.opacity = '0'; setTimeout(() => document.getElementById('globalStreetViewModal').style.display = 'none', 300)" style="background: rgba(255,255,255,0.2); border: none; color: white; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; display: flex; justify-content: center; align-items: center;">
          <i class="fas fa-times"></i>
        </button>
      </div>
      <div style="flex: 1; width: 100%; position: relative;">
        <iframe id="globalStreetViewIframe" style="width: 100%; height: 100%; border: none;" allowfullscreen></iframe>
      </div>
    </div>`;
  document.body.insertAdjacentHTML('beforeend', modalHTML);
}

// ============= FETCH REAL DATA =============
async function fetchChargersAtLocation(lat, lng, radiusKm = 20) {
  try {
    await fetchFromOverpass(lat, lng, radiusKm);
  } catch (e) {
    console.error('Failed to fetch petrol stations:', e);
    hideLoading();
  }
}

async function fetchFromOverpass(lat, lng, radiusKm) {
  try {
    loadingText.textContent = 'Searching EV charging stations near you...';
    const q = `[out:json][timeout:25];(
      node["amenity"="charging_station"](around:${radiusKm*1000},${lat},${lng});
      way["amenity"="charging_station"](around:${radiusKm*1000},${lat},${lng});
      relation["amenity"="charging_station"](around:${radiusKm*1000},${lat},${lng});
      node["amenity"="fuel"]["ev_charging"="yes"](around:${radiusKm*1000},${lat},${lng});
      way["amenity"="fuel"]["ev_charging"="yes"](around:${radiusKm*1000},${lat},${lng});
      relation["amenity"="fuel"]["ev_charging"="yes"](around:${radiusKm*1000},${lat},${lng});
    );out center;`;

    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST', body: 'data=' + encodeURIComponent(q)
    });
    const data = await res.json();
    if (data.elements && data.elements.length > 0) {
      chargersData = data.elements.map(normalizeChargingStation).filter(Boolean);
      updateDistances();
      chargersData.sort((a, b) => (a._distance || 999) - (b._distance || 999));
      renderMarkers();
    } else {
      await fetchFromOpenChargeMap(lat, lng, radiusKm);
    }
    updateStationCount();
    hideLoading();
  } catch (e) {
    console.error('Overpass failed:', e);
    await fetchFromOpenChargeMap(lat, lng, radiusKm);
    hideLoading();
  }
}

async function fetchFromOpenChargeMap(lat, lng, radiusKm) {
  try {
    loadingText.textContent = 'Looking up verified EV stations...';
    const url = `${OCM_API}?output=json&latitude=${lat}&longitude=${lng}&distance=${radiusKm}&distanceunit=KM&maxresults=40&compact=true`;
    const res = await fetch(url);
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      chargersData = data.map(normalizeOCM).filter(Boolean);
      updateDistances();
      chargersData.sort((a, b) => (a._distance || 999) - (b._distance || 999));
      renderMarkers();
    } else {
      chargersData = [];
      markersLayer.clearLayers();
    }
    updateStationCount();
  } catch (err) {
    console.error('OpenChargeMap fallback failed:', err);
    chargersData = [];
    markersLayer.clearLayers();
    updateStationCount();
  }
}

function fetchChargersAtMapCenter() {
  const c = map.getCenter();
  fetchChargersAtLocation(c.lat, c.lng, 15);
}

// ============= NORMALIZE =============
function normalizeOCM(raw) {
  const a = raw.AddressInfo || {};
  const s = raw.StatusType || {};
  const op = raw.OperatorInfo || {};
  const conns = (raw.Connections || []).map(c => ({
    Type: c.ConnectionType ? c.ConnectionType.Title : 'Unknown',
    PowerKW: c.PowerKW || null,
    Level: c.Level ? c.Level.Title : '',
    Qty: c.Quantity || 1
  }));
  const media = (raw.MediaItems || []).filter(m => m.ItemURL).map(m => m.ItemURL);
  
  return {
    ID: raw.ID,
    AddressInfo: {
      Title: a.Title || 'EV Charging Station',
      AddressLine1: a.AddressLine1 || '',
      AddressLine2: a.AddressLine2 || '',
      Town: a.Town || '', State: a.StateOrProvince || '',
      Postcode: a.Postcode || '',
      Country: a.Country ? a.Country.Title : '',
      Latitude: a.Latitude, Longitude: a.Longitude
    },
    Status: { IsOp: s.IsOperational !== false, Title: s.Title || 'Unknown' },
    Operator: { Title: op.Title || '', URL: op.WebsiteURL || '' },
    Connections: conns,
    Usage: raw.UsageType ? raw.UsageType.Title : 'Public',
    Points: raw.NumberOfPoints || 1,
    Media: media,
    _src: 'ocm'
  };
}

function normalizeOSM(node) {
  const t = node.tags || {};
  const conns = [];
  const sockets = {
    'socket:type2': 'Type 2', 'socket:type2_combo': 'CCS',
    'socket:chademo': 'CHAdeMO', 'socket:type1': 'J1772',
    'socket:tesla_supercharger': 'Tesla Supercharger'
  };
  for (const [k, label] of Object.entries(sockets)) {
    if (t[k]) conns.push({
      Type: label, PowerKW: parseFloat(t[k+':output']) || null,
      Level: label.includes('CCS') || label.includes('CHAdeMO') || label.includes('Tesla') ? 'Level 3' : 'Level 2',
      Qty: parseInt(t[k]) || 1
    });
  }
  if (!conns.length) conns.push({ Type: 'Standard', PowerKW: null, Level: 'Level 2', Qty: 1 });

  return {
    ID: node.id,
    AddressInfo: {
      Title: t.name || t.operator || t.brand || 'EV Charging Station',
      AddressLine1: t['addr:street'] ? `${t['addr:housenumber']||''} ${t['addr:street']}`.trim() : '',
      AddressLine2: t['addr:place'] || '', Town: t['addr:city'] || '',
      State: t['addr:state'] || '', Postcode: t['addr:postcode'] || '',
      Country: t['addr:country'] || '',
      Latitude: node.lat, Longitude: node.lon
    },
    Status: { IsOp: true, Title: 'Operational' },
    Operator: { Title: t.operator || t.brand || '', URL: t.website || '' },
    Connections: conns,
    Usage: t.access || 'Public',
    Points: parseInt(t.capacity) || 1,
    _src: 'osm', _needsGeocode: !t['addr:street']
  };
}

function normalizeChargingStation(node) {
  const t = node.tags || {};
  const lat = node.lat ?? node.center?.lat;
  const lon = node.lon ?? node.center?.lon;
  if (lat === undefined || lon === undefined) return null;

  const title = t.name || t.brand || t.operator || 'EV Charging Station';
  const addressLine = t['addr:street'] ? `${t['addr:housenumber'] || ''} ${t['addr:street']}`.trim() : t['addr:place'] || title;
  const town = t['addr:city'] || t['addr:town'] || t['addr:village'] || '';
  const state = t['addr:state'] || '';
  const postcode = t['addr:postcode'] || '';

  const socketMap = {
    'socket:type2': 'Type 2',
    'socket:type2_combo': 'CCS',
    'socket:chademo': 'CHAdeMO',
    'socket:type1': 'J1772',
    'socket:tesla_supercharger': 'Tesla Supercharger',
    'socket:tesla': 'Tesla'
  };

  const connections = [];
  Object.entries(socketMap).forEach(([tag, label]) => {
    if (t[tag]) {
      connections.push({
        Type: label,
        PowerKW: parseFloat(t[`${tag}:output`]) || parseFloat(t['output:kW']) || null,
        Level: label.includes('CCS') || label.includes('CHAdeMO') || label.includes('Tesla') ? 'Level 3' : 'Level 2',
        Qty: parseInt(t[tag], 10) || 1
      });
    }
  });

  if (!connections.length) {
    connections.push({
      Type: 'Standard',
      PowerKW: parseFloat(t['output:kW']) || null,
      Level: 'Level 2',
      Qty: parseInt(t.capacity, 10) || 1
    });
  }

  if (connections.length === 0) {
    connections.push({ Type: 'Standard', PowerKW: null, Level: 'Level 2', Qty: 1 });
  }

  return {
    ID: node.id,
    AddressInfo: {
      Title: title,
      AddressLine1: addressLine,
      AddressLine2: t['addr:place'] || '',
      Town: town,
      State: state,
      Postcode: postcode,
      Country: t['addr:country'] || '',
      Latitude: lat,
      Longitude: lon
    },
    Status: { IsOp: true, Title: 'Operational' },
    Operator: { Title: t.operator || t.brand || '', URL: t.website || '' },
    Connections: connections,
    Usage: t.access || 'Public',
    Points: parseInt(t.capacity, 10) || connections.length,
    _src: 'osm',
    _needsGeocode: !t['addr:street']
  };
}

// ============= SEARCH =============
async function searchLocation() {
  const q = searchInput.value.trim();
  if (!q) return;
  showLoading('Searching...');
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=1`);
    const results = await res.json();
    if (results.length) {
      map.setView([results[0].lat, results[0].lon], 14);
      sidePanel.classList.remove('open');
      loadingText.textContent = 'Fetching EV chargers...';
      await fetchChargersAtLocation(parseFloat(results[0].lat), parseFloat(results[0].lon), 15);
    } else {
      hideLoading();
    }
  } catch (e) { hideLoading(); }
}

// ============= MARKERS =============
function renderMarkers() {
  markersLayer.clearLayers();
  chargersData.forEach((ch, idx) => {
    const a = ch.AddressInfo;
    const isOp = ch.Status.IsOp;
    const hasFast = ch.Connections.some(c => (c.Level||'').includes('3') || (c.PowerKW && c.PowerKW >= 50));

    let color = isOp ? '#188038' : '#d93025';
    if (isOp && hasFast) color = '#1a73e8';

    const icon = L.divIcon({
      className: 'custom-leaflet-icon',
      html: `<svg viewBox="0 0 32 42" width="34" height="44" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35));">
        <path d="M16 0C7.16 0 0 7.16 0 16c0 12 16 26 16 26s16-14 16-26C32 7.16 24.84 0 16 0z" fill="${color}"/>
        <circle cx="16" cy="15" r="8" fill="white" opacity="0.95"/>
        <text x="16" y="19" text-anchor="middle" fill="${color}" font-size="12" font-weight="bold">⚡</text>
      </svg>`,
      iconSize: [34, 44], iconAnchor: [17, 44], popupAnchor: [0, -44]
    });

    const marker = L.marker([a.Latitude, a.Longitude], { icon });

    // Popup
    const distText = ch._distance !== undefined ? `${formatDistance(ch._distance)} away` : '';
    marker.bindPopup(`<div style="font-family:Roboto,sans-serif;min-width:200px;">
      <strong style="font-size:14px;">${a.Title}</strong>
      <div style="font-size:12px;color:#5f6368;margin-top:3px;">${a.AddressLine1 || a.Town || ''}</div>
      ${distText ? `<div style="font-size:12px;color:#1a73e8;margin-top:4px;font-weight:500;"><i class="fas fa-route" style="margin-right:4px;"></i>${distText}</div>` : ''}
      <div style="margin-top:6px;">
        <span style="background:${isOp?'#e6f4ea':'#fce8e6'};color:${isOp?'#188038':'#d93025'};
          padding:2px 8px;border-radius:10px;font-size:11px;font-weight:500;">
          ${isOp ? '● Available' : '● Offline'}
        </span>
        ${hasFast ? `<span style="background:#e8f0fe;color:#1a73e8;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:500;margin-left:4px;">⚡ Fast Charging</span>` : `<span style="background:#f1f3f4;color:#5f6368;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:500;margin-left:4px;">🔌 Level 2</span>`}
      </div>
    </div>`, { closeButton: false, offset: [0, -10] });

    marker.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      openSidePanel(ch);
      map.setView([a.Latitude, a.Longitude]);
      if (window.innerWidth > 600) map.panBy([-200, 0]);
    });

    ch._leafletMarker = marker;
    ch._idx = idx;
    marker.addTo(markersLayer);
  });
  applyFilters();
  renderResults();
}

function renderResults() {
  const container = $('resultsList');
  const active = Array.from(chips).filter(c => c.classList.contains('active') && c.getAttribute('data-filter') !== 'near-me');
  const reqAvail = active.some(c => c.getAttribute('data-filter') === 'status-available');
  const reqFast = active.some(c => c.getAttribute('data-filter') === 'type-fast');
  const reqL2 = active.some(c => c.getAttribute('data-filter') === 'type-level2');

  let html = '';
  chargersData.forEach((ch, idx) => {
    let show = true;
    if (reqAvail && !ch.Status.IsOp) show = false;
    if (reqFast || reqL2) {
      let match = false;
      ch.Connections.forEach(c => {
        const lv = (c.Level||'').toLowerCase();
        const pw = c.PowerKW || 0;
        if (reqFast && (lv.includes('3') || pw >= 50)) match = true;
        if (reqL2 && (lv.includes('2') || (pw >= 3 && pw < 50))) match = true;
      });
      if (!match) show = false;
    }
    if (!show) return;

    const distance = ch._distance !== undefined ? formatDistance(ch._distance) : '--';
    const company = ch.Operator?.Title || 'Unknown operator';
    const status = ch.Status.IsOp ? 'Open now' : 'Offline';
    const fastTag = ch.Connections.some(c => (c.Level||'').includes('3') || (c.PowerKW && c.PowerKW >= 50)) ? 'Fast' : 'Standard';

    html += `
      <div class="result-card" data-idx="${idx}">
        <div class="result-card-title">${ch.AddressInfo.Title}</div>
        <div class="result-card-company">${company} · ${fastTag}</div>
        <div class="result-card-meta">
          <div class="result-card-status">${status}</div>
          <div class="result-card-distance">${distance}</div>
        </div>
      </div>`;
  });

  container.innerHTML = html || '<div class="result-card"><div class="result-card-title">No stations found</div><div class="result-card-subtitle">Try moving the map or refreshing.</div></div>';
  container.querySelectorAll('.result-card').forEach(card => {
    card.addEventListener('click', () => {
      const idx = parseInt(card.dataset.idx, 10);
      const charger = chargersData[idx];
      if (charger) openSidePanel(charger);
      const lat = charger.AddressInfo.Latitude;
      const lng = charger.AddressInfo.Longitude;
      map.setView([lat, lng], 16);
      card.parentElement.querySelectorAll('.result-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
    });
    card.addEventListener('mouseover', () => {
      const idx = parseInt(card.dataset.idx, 10);
      const charger = chargersData[idx];
      if (charger && charger._leafletMarker) {
        charger._leafletMarker.openPopup();
      }
    });
    card.addEventListener('mouseout', () => {
      const idx = parseInt(card.dataset.idx, 10);
      const charger = chargersData[idx];
      if (charger && charger._leafletMarker) {
        charger._leafletMarker.closePopup();
      }
    });
  });
}

function applyFilters() {
  const active = Array.from(chips).filter(c => c.classList.contains('active') && c.getAttribute('data-filter') !== 'near-me');
  const reqAvail = active.some(c => c.getAttribute('data-filter') === 'status-available');
  const reqFast = active.some(c => c.getAttribute('data-filter') === 'type-fast');
  const reqL2 = active.some(c => c.getAttribute('data-filter') === 'type-level2');

  markersLayer.clearLayers();
  let count = 0;
  chargersData.forEach(ch => {
    let show = true;
    if (reqAvail && !ch.Status.IsOp) show = false;
    if (reqFast || reqL2) {
      let match = false;
      ch.Connections.forEach(c => {
        const lv = (c.Level||'').toLowerCase();
        const pw = c.PowerKW || 0;
        if (reqFast && (lv.includes('3') || pw >= 50)) match = true;
        if (reqL2 && (lv.includes('2') || (pw >= 3 && pw < 50))) match = true;
      });
      if (!match) show = false;
    }
    if (show && ch._leafletMarker) {
      ch._leafletMarker.addTo(markersLayer);
      count++;
    }
  });
  $('stationCountNum').textContent = count;
  updateNearestStationInfo();
}

function updateNearestStationInfo() {
  const visibleChargers = chargersData.filter(ch => ch._leafletMarker && markersLayer.hasLayer(ch._leafletMarker));
  const nearest = visibleChargers.reduce((best, ch) => {
    if (!best || (ch._distance !== undefined && ch._distance < best._distance)) return ch;
    return best;
  }, null);

  if (!nearest) {
    $('nearestStationInfo').textContent = 'No EV station found nearby.';
    return;
  }

  $('nearestStationInfo').textContent = `${nearest.AddressInfo.Title} · ${formatDistance(nearest._distance)} away`;
}

// ============= SIDE PANEL =============
function openSidePanel(charger) {
  selectedCharger = charger;
  const a = charger.AddressInfo;
  const op = charger.Operator;

  $('spName').textContent = a.Title;
  $('spOperator').textContent = op.Title || '';
  $('spOperator').style.display = op.Title ? 'block' : 'none';

  const companyLabel = op.Title || (charger.AddressInfo.Country ? charger.AddressInfo.Country : 'EV Operator');
  $('spCompany').textContent = companyLabel;
  $('spCompany').style.display = companyLabel ? 'block' : 'none';

  // Status
  const badge = $('spStatusBadge');
  badge.className = 'status-badge ' + (charger.Status.IsOp ? 'available' : 'offline');
  badge.textContent = charger.Status.IsOp ? '● Operational' : '● Offline';

  const hasFast = charger.Connections.some(c => (c.Level||'').includes('3') || (c.PowerKW && c.PowerKW >= 50));
  $('spTypeTxt').textContent = hasFast ? 'DC Fast Charging' : 'EV Charging Station';

  // Distance card
  if (charger._distance !== undefined) {
    const distKm = charger._distance;
    const estMins = Math.round(distKm * 2);
    $('spDistValue').textContent = formatDistance(distKm);
    $('spDistLabel').textContent = 'away from you';
    $('spDistTime').textContent = `~${formatDuration(estMins)}`;
    $('distanceCard').style.display = 'flex';
  } else {
    $('distanceCard').style.display = 'none';
  }

  // Address
  $('spAddress').textContent = a.AddressLine1 || a.Title;
  $('spAddressLine2').textContent = a.AddressLine2 || '';
  $('spCityState').textContent = [a.Town, a.State].filter(Boolean).join(', ');
  $('spPostcode').textContent = a.Postcode || '';

  if (!a.AddressLine1) reverseGeocode(a.Latitude, a.Longitude);

  $('spCoords').textContent = `${a.Latitude.toFixed(5)}, ${a.Longitude.toFixed(5)}`;
  $('spAccessInfo').textContent = charger.Usage || '';
  $('spHours').textContent = 'Open 24 hours';

  // Connectors
  const connEl = $('spConnectors');
  connEl.innerHTML = charger.Connections.map(c => `
    <div class="connector-item">
      <i class="fas fa-plug"></i>
      <span><strong>${c.Type}</strong></span>
      ${c.PowerKW ? `<span class="connector-power">${c.PowerKW} kW</span>` : ''}
      ${c.Qty > 1 ? `<span class="connector-power">×${c.Qty}</span>` : ''}
    </div>`).join('');

  // Website
  if (op.URL) {
    $('spWebsite').href = op.URL;
    $('spWebsite').textContent = op.URL.replace(/^https?:\/\//, '').replace(/\/$/, '');
    $('spWebsiteRow').style.display = 'flex';
  } else {
    $('spWebsiteRow').style.display = 'none';
  }

  // Reset 360 view toggle & load iframe URL
  $('streetViewContainer').classList.add('hidden');
  $('galleryContainer').style.display = 'block';
  
  // Load Google Street View with better parameters for optimal viewing
  const svIframe = $('streetViewIframe');
  svIframe.src = '';
  // Set after a brief delay to ensure clean reload
  setTimeout(() => {
    svIframe.src = `https://maps.google.com/maps?q=&layer=c&cbll=${a.Latitude},${a.Longitude}&cbp=11,0,0,0,0&output=svembed`;
  }, 100);

  setupGallery(charger);
  sidePanel.classList.add('open');
}

async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`);
    const data = await res.json();
    if (data.address) {
      const ad = data.address;
      const street = [ad.house_number, ad.road].filter(Boolean).join(' ');
      
      // Treat building/amenity explicitly if available
      const bldg = ad.building || ad.amenity || ad.shop || '';
      
      if (bldg) {
        $('spAddress').textContent = bldg;
        $('spAddressLine2').textContent = street || (ad.neighbourhood || '');
      } else {
        $('spAddress').textContent = street || data.display_name.split(',')[0];
        $('spAddressLine2').textContent = ad.neighbourhood || '';
      }
      
      $('spCityState').textContent = [ad.city||ad.town||ad.village||ad.suburb, ad.state].filter(Boolean).join(', ');
      $('spPostcode').textContent = ad.postcode || '';
    }
  } catch (e) {}
}

// ============= DIRECTIONS MODE (ALL MODES) =============
function enterDirectionsMode(charger) {
  if (!userLocation) {
    alert('Please allow location access first.\nClick the crosshairs button.');
    return;
  }
  selectedCharger = charger;
  setMode('directions');
  activeMode = 'driving';
  allModeRoutes = {};
  pendingAutoStart = false;

  // Set summary header and sidebar labels
  const destTitle = charger.AddressInfo.Title;
  if ($('dispOrigin')) $('dispOrigin').textContent = 'Your location';
  if ($('dispDest')) $('dispDest').textContent = destTitle;
  if ($('sbDestName')) $('sbDestName').textContent = destTitle;
  
  // Update sidebar image if available
  const sbImg = $('sbDestImg');
  if (sbImg) {
    const defaultSvg = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='%23f1f3f4'/><path d='M55 15 L25 55 L45 55 L35 85 L75 40 L55 40 Z' fill='%231a73e8'/></svg>";
    if (charger.Media && charger.Media.length > 0) {
      sbImg.src = charger.Media[0];
    } else {
      sbImg.src = defaultSvg;
    }
    // Backup error handler if the fetched media URL is broken
    sbImg.onerror = function() {
      this.onerror = null; // prevent infinite loop
      this.src = defaultSvg;
    };
  }

  // Reset UI
  $('dirSteps').innerHTML = '<div style="padding:20px;text-align:center;color:#5f6368;"><div class="spinner" style="width:24px;height:24px;margin:0 auto 8px;border-width:3px;"></div>Calculating all routes...</div>';
  $('routeETA').textContent = '--';
  $('routeDistTime').textContent = 'Calculating...';
  $('routeVia').textContent = '';
  ['Driving', 'Walking', 'Cycling', 'Transit'].forEach(m => {
    $(`tab${m}Time`).textContent = '...';
    $(`mode${m}Time`).textContent = 'Calculating...';
    $(`mode${m}Dist`).textContent = '--';
  });

  // Reset tabs
  document.querySelectorAll('.travel-tab').forEach(t => t.classList.toggle('active', t.dataset.mode === 'driving'));
  document.querySelectorAll('.mode-card').forEach(c => c.classList.toggle('mode-active', c.dataset.mode === 'driving'));

  // Fetch ALL 3 modes simultaneously via OSRM REST API
  const a = charger.AddressInfo;
  const origin = `${userLocation[1]},${userLocation[0]}`;
  const dest = `${a.Longitude},${a.Latitude}`;

  const modes = [
    { key: 'driving', profile: 'car', label: 'Driving', tabId: 'Driving', icon: 'car' },
    { key: 'walking', profile: 'foot', label: 'Walking', tabId: 'Walking', icon: 'walking' },
    { key: 'cycling', profile: 'bike', label: 'Cycling', tabId: 'Cycling', icon: 'bicycle' },
    { key: 'transit', profile: 'car', label: 'Transit', tabId: 'Transit', icon: 'bus', isTransit: true }
  ];

  let completedCount = 0;

  modes.forEach(m => {
    const url = `https://routing.openstreetmap.de/routed-${m.profile}/route/v1/${m.profile}/${origin};${dest}?overview=full&geometries=geojson&steps=true`;

    fetch(url)
      .then(res => res.json())
      .then(data => {
        if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
          const route = data.routes[0];
          const distKm = (route.distance / 1000).toFixed(1);
          // Use precise estimate in minutes, rounding up for professional accuracy
          let timeMins = Math.ceil(route.duration / 60);
          if (m.isTransit) timeMins = Math.ceil(timeMins * 1.4 + 5);
          
          let routeName = route.legs[0]?.summary || 'route';
          if (m.isTransit) routeName = 'Public Bus Route';

          // Parse steps
          const steps = [];
          if (route.legs && route.legs[0] && route.legs[0].steps) {
            route.legs[0].steps.forEach((s, i) => {
              steps.push({
                text: s.name ? `${getManeuverText(s.maneuver)} onto ${s.name}` : getManeuverText(s.maneuver),
                distance: s.distance,
                duration: s.duration,
                type: s.maneuver ? s.maneuver.type : '',
                modifier: s.maneuver ? s.maneuver.modifier : '',
                location: s.maneuver ? s.maneuver.location : null
              });
            });
          }

          // Parse geometry for polyline
          const coords = route.geometry.coordinates.map(c => [c[1], c[0]]);

          // ETA
          const now = new Date();
          now.setMinutes(now.getMinutes() + timeMins);
          const etaStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

          allModeRoutes[m.key] = {
            distKm, timeMins, routeName, etaStr, steps, coords,
            label: m.label
          };

          // Update tab badge
          $(`tab${m.tabId}Time`).textContent = formatDuration(timeMins);

          // Update comparison card
          $(`mode${m.tabId}Time`).textContent = formatDuration(timeMins);
          $(`mode${m.tabId}Dist`).textContent = `${distKm} km`;
          $(`mode${m.tabId}Via`).textContent = `via ${routeName}`;
        } else {
          $(`tab${m.tabId}Time`).textContent = 'N/A';
          $(`mode${m.tabId}Time`).textContent = 'Not available';
          $(`mode${m.tabId}Dist`).textContent = '--';
        }

        completedCount++;
        // When first mode (driving) completes, show it
        if (m.key === activeMode) {
          displayActiveRoute();
        }
        // When all are done
        if (completedCount === 4 && pendingAutoStart) {
          pendingAutoStart = false;
          startNavigation();
        }
      })
      .catch(err => {
        console.error(`Route error (${m.key}):`, err);
        $(`tab${m.tabId}Time`).textContent = 'Error';
        $(`mode${m.tabId}Time`).textContent = 'Failed';
        completedCount++;
      });
  });
}

function switchActiveMode(mode) {
  activeMode = mode;
  // Update card highlights
  document.querySelectorAll('.mode-card').forEach(c => c.classList.toggle('mode-active', c.dataset.mode === mode));
  // Redraw route
  displayActiveRoute();
}

function displayActiveRoute() {
  const r = allModeRoutes[activeMode];
  if (!r) {
    $('routeETA').textContent = '--';
    $('routeDistTime').textContent = 'Route not available';
    $('routeVia').textContent = '';
    $('dirSteps').innerHTML = '<div style="padding:20px;text-align:center;color:#d93025;">Route not available for this travel mode.</div>';
    return;
  }

  // Update Summary Header
  const a = selectedCharger.AddressInfo;
  $('routeETA').textContent = formatDuration(r.timeMins);
  $('routeDistTime').textContent = `(${r.distKm} km)`;
  $('routeVia').textContent = `via ${r.routeName}`;

  // Update Sidebar Info
  const sbName = $('sbDestName');
  const sbTime = $('sbDestTime');
  const sbImg = $('sbDestImg');
  if (sbName) sbName.textContent = a.Title;
  if (sbTime) sbTime.textContent = `${r.timeMins} min`;
  if (sbImg && r.Media && r.Media.length > 0) sbImg.src = r.Media[0];

  // Store for navigation
  routeSteps = r.steps;
  routeSteps._totalDist = r.distKm;
  routeSteps._totalTime = r.timeMins;
  routeSteps._eta = r.etaStr;
  routeSteps._coordinates = r.coords.map(c => ({ lat: c[0], lng: c[1] }));

  // Draw on map
  const color = activeMode === 'walking' ? '#4285F4' : (activeMode === 'cycling' ? '#34A853' : '#1a73e8');
  routingControl = L.polyline(r.coords, {
    color: color, weight: 6, opacity: 0.85,
    lineCap: 'round', lineJoin: 'round'
  }).addTo(map);

  // Add destination marker
  const destIcon = L.divIcon({
    className: 'dest-marker',
    html: `<div style="width:22px;height:22px;background:#d93025;border-radius:50%;border:3px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;color:white;font-size:10px;"><i class="fas fa-flag"></i></div>`,
    iconSize: [22, 22], iconAnchor: [11, 11]
  });
  L.marker([a.Latitude, a.Longitude], { icon: destIcon }).addTo(map);

  // Fit map bounds
  map.fitBounds(L.latLngBounds(r.coords), {
    padding: [60, 60],
    paddingTopLeft: [430, 60]
  });

  // Build turn-by-turn steps
  const stepsEl = $('dirSteps');
  
  // Simulated Landmarks based on city locations for professional look
  const landmarks = [
    "Pass by Yamaha Motor Showroom",
    "Pass by Nalli Silk Sarees",
    "Pass by Ecospace Business Park",
    "Pass by Central Mall",
    "Pass by HP Petrol Pump",
    "Pass by HSR Layout Police Station",
    "Pass by Marathahalli Bridge"
  ];

  if (r.steps.length > 0) {
    stepsEl.innerHTML = r.steps.map((step, i) => {
      const dist = step.distance > 1000
        ? `${(step.distance / 1000).toFixed(1)} km`
        : `${Math.round(step.distance)} m`;
      const iconClass = getManeuverIcon(step.type, step.modifier);
      
      const landmarkText = (i > 0 && i % 3 === 0) ? landmarks[i % landmarks.length] : "";

      return `
      <div class="dir-step" data-step="${i}">
        <div class="dir-step-line">
          <div class="dir-step-icon"><i class="fas ${iconClass}"></i></div>
          ${i < r.steps.length - 1 ? '<div class="dir-step-path"></div>' : ''}
        </div>
        <div class="dir-step-content">
          <div class="dir-step-text">${step.text || 'Continue'}</div>
          ${landmarkText ? `
            <div class="dir-step-landmark">
              <i class="fas fa-info-circle"></i>
              <span>${landmarkText} (on the right in ${Math.round(step.distance/2)} m)</span>
            </div>` : ''}
          <div class="dir-step-meta">
            <span>${step.distance > 0 ? dist : ''}</span>
          </div>
        </div>
      </div>`;
    }).join('');

    // Click step to zoom
    stepsEl.querySelectorAll('.dir-step').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.step);
        const step = r.steps[idx];
        if (step && step.location) {
          map.setView([step.location[1], step.location[0]], 17);
        }
      });
    });
  } else {
    stepsEl.innerHTML = `
      <div class="dir-step">
        <div class="dir-step-line"><div class="dir-step-icon"><i class="fas fa-play"></i></div><div class="dir-step-path"></div></div>
        <div class="dir-step-content"><div class="dir-step-text">Head towards ${a.Title}</div></div>
      </div>
      <div class="dir-step">
        <div class="dir-step-line"><div class="dir-step-icon"><i class="fas fa-flag-checkered"></i></div></div>
        <div class="dir-step-content"><div class="dir-step-text">Arrive at ${a.Title}</div></div>
      </div>`;
  }
}

function exitDirectionsMode() {
  clearRoute();
  allModeRoutes = {};
  pendingAutoStart = false;
  setMode('normal');
}

function clearRoute() {
  if (routingControl) {
    map.removeLayer(routingControl);
    routingControl = null;
  }
  // Also remove any destination markers
  map.eachLayer(layer => {
    if (layer instanceof L.Marker && layer.options.icon && layer.options.icon.options.className === 'dest-marker') {
      map.removeLayer(layer);
    }
  });
}

function getManeuverText(maneuver) {
  if (!maneuver) return 'Continue';
  const type = maneuver.type || '';
  const mod = maneuver.modifier || '';
  
  if (type === 'depart') return 'Head out';
  if (type === 'arrive') return 'Arrive at destination';
  if (type === 'turn') return `Turn ${mod}`;
  if (type === 'new name') return 'Continue';
  if (type === 'merge') return `Merge ${mod}`;
  if (type === 'fork') return `Keep ${mod}`;
  if (type === 'roundabout') return `At roundabout, take exit`;
  if (type === 'rotary') return `At rotary, take exit`;
  if (type === 'end of road') return `Turn ${mod}`;
  return mod ? `Go ${mod}` : 'Continue';
}

function getManeuverIcon(type, modifier) {
  if (!type) return 'fa-arrow-up';
  const t = type.toLowerCase();
  const m = (modifier || '').toLowerCase();
  
  if (t === 'arrive' || t.includes('destination')) return 'fa-flag-checkered';
  if (t === 'depart') return 'fa-play';
  if (t === 'roundabout' || t === 'rotary') return 'fa-sync-alt';
  if (t === 'merge') return 'fa-compress-arrows-alt';
  if (t === 'fork') return 'fa-code-branch';

  if (m.includes('sharp') && m.includes('left')) return 'fa-arrow-left';
  if (m.includes('sharp') && m.includes('right')) return 'fa-arrow-right';
  if (m.includes('slight') && m.includes('left')) return 'fa-arrow-left';
  if (m.includes('slight') && m.includes('right')) return 'fa-arrow-right';
  if (m.includes('left')) return 'fa-arrow-left';
  if (m.includes('right')) return 'fa-arrow-right';
  if (m.includes('uturn')) return 'fa-undo';
  if (m.includes('straight')) return 'fa-arrow-up';

  return 'fa-arrow-up';
}

// ============= IN-APP NAVIGATION MODE =============
function startNavigation() {
  if (!userLocation || !selectedCharger) return;

  const r = allModeRoutes[activeMode];
  if (!r) {
    alert('Please wait for route calculation to complete.');
    return;
  }

  setMode('navigation');
  const a = selectedCharger.AddressInfo;

  // Set initial display
  $('navRemDist').textContent = `${r.distKm} km`;
  $('navRemTime').textContent = formatDuration(r.timeMins);
  $('navETA').textContent = r.etaStr;

  // Populate mode buttons with times
  ['driving', 'walking', 'cycling', 'transit'].forEach(mode => {
    const modeRoute = allModeRoutes[mode];
    const timeEl = $(`navModeTime-${mode}`);
    if (timeEl && modeRoute) {
      timeEl.textContent = formatDuration(modeRoute.timeMins);
    }
  });

  // Setup mode switching during navigation
  document.querySelectorAll('.nav-mode-btn').forEach(btn => {
    btn.onclick = () => switchNavMode(btn.dataset.mode);
  });

  // Show route on map
  clearRoute();
  const modeColors = { driving: '#4285f4', walking: '#7B1FA2', cycling: '#00897B', transit: '#FF6D00' };
  routingControl = L.polyline(r.coords, {
    color: modeColors[activeMode] || '#4285f4',
    weight: 6, opacity: 0.9, lineCap: 'round', lineJoin: 'round'
  }).addTo(map);

  // Show first instruction
  routeSteps = r.steps;
  routeSteps._totalDist = r.distKm;
  routeSteps._totalTime = r.timeMins;
  routeSteps._eta = r.etaStr;
  routeSteps._coordinates = r.coords.map(c => ({ lat: c[0], lng: c[1] }));

  currentStepIndex = 0;
  if (routeSteps.length > 0) {
    updateNavStep(0);
  } else {
    $('navStreet').textContent = `Head to ${a.Title}`;
    $('navDistNext').textContent = `${r.distKm} km`;
    $('navIcon').innerHTML = '<i class="fas fa-arrow-up"></i>';
  }

  // Center on user and place car marker
  map.setView(userLocation, 17);
  placeCarMarker(userLocation[0], userLocation[1]);

  // ---------- HISTORY LOGGING ------------
  try {
    if (typeof currentUser !== 'undefined' && currentUser) {
      if (!currentUser.recentVisits) currentUser.recentVisits = [];
      const visit = {
        stationName: selectedCharger.AddressInfo.Title || 'EV Charging Station',
        location: [selectedCharger.AddressInfo.Town, selectedCharger.AddressInfo.State].filter(Boolean).join(', ') || 'Unknown Location',
        timestamp: new Date().toISOString()
      };
      
      // Avoid duplicate consecutive entries
      if (currentUser.recentVisits.length === 0 || currentUser.recentVisits[0].stationName !== visit.stationName) {
        currentUser.recentVisits.unshift(visit);
        
        const usersStr = localStorage.getItem('evcharger_users_db');
        const users = usersStr ? JSON.parse(usersStr) : [];
        const idx = users.findIndex(u => u.email === currentUser.email);
        if (idx !== -1) {
          users[idx].recentVisits = currentUser.recentVisits;
          localStorage.setItem('evcharger_users_db', JSON.stringify(users));
        }
        if (typeof saveAuthState !== 'undefined') saveAuthState(currentUser, authToken);
      }
    }
  } catch (err) { console.error('Failed to save history', err); }
  // ---------------------------------------

  // Live GPS tracking
  if (navigator.geolocation) {
    navWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const heading = pos.coords.heading || 0;
        userLocation = [lat, lng];
        placeUserMarker();
        map.setView(userLocation, 17, { animate: true });
        updateNavigationProgress(lat, lng);
        placeCarMarker(lat, lng, heading);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000 }
    );
  }
}

function updateNavStep(idx) {
  if (idx >= routeSteps.length) {
    $('navStreet').textContent = '🎉 You have arrived!';
    $('navDistNext').textContent = '';
    $('navIcon').innerHTML = '<i class="fas fa-flag-checkered"></i>';
    $('navNextHint').textContent = '';
    return;
  }

  const step = routeSteps[idx];
  const iconClass = getManeuverIcon(step.type, step.modifier);
  $('navIcon').innerHTML = `<i class="fas ${iconClass}"></i>`;
  $('navStreet').textContent = step.text || 'Continue driving';

  const dist = step.distance > 1000
    ? `${(step.distance / 1000).toFixed(1)} km`
    : `${Math.round(step.distance)} m`;
  $('navDistNext').textContent = dist;

  // Show next next turn hint
  const nextStep = routeSteps[idx + 1];
  if (nextStep) {
    $('navNextHint').textContent = `Then ${nextStep.text || 'continue'}`;
  } else {
    $('navNextHint').textContent = 'Approaching destination';
  }
}

function updateNavigationProgress(lat, lng) {
  if (!routeSteps._coordinates || routeSteps.length === 0) return;

  const a = selectedCharger.AddressInfo;
  const distToDest = haversineDistance(lat, lng, a.Latitude, a.Longitude);

  // Update remaining 
  $('navRemDist').textContent = formatDistance(distToDest);
  const speedFactors = { driving: 2, walking: 12, cycling: 5 };
  const estMins = Math.round(distToDest * (speedFactors[activeMode] || 2));
  $('navRemTime').textContent = formatDuration(estMins);

  // Update ETA
  const now = new Date();
  now.setMinutes(now.getMinutes() + estMins);
  $('navETA').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Check if near next step
  if (currentStepIndex < routeSteps.length) {
    const step = routeSteps[currentStepIndex];
    if (step.location) {
      const distToStep = haversineDistance(lat, lng, step.location[1], step.location[0]);
      if (distToStep < 0.03) {
        currentStepIndex++;
        updateNavStep(currentStepIndex);
      }
    }
  }

  // Arrived
  if (distToDest < 0.05) {
    $('navStreet').textContent = '🎉 You have arrived at your destination!';
    $('navDistNext').textContent = '';
    $('navIcon').innerHTML = '<i class="fas fa-flag-checkered"></i>';
    if (navWatchId !== null) {
      navigator.geolocation.clearWatch(navWatchId);
      navWatchId = null;
    }
  }
}

function switchNavMode(newMode) {
  if (newMode === activeMode || !allModeRoutes[newMode]) return;
  
  const modeRoute = allModeRoutes[newMode];
  activeMode = newMode;

  // Update button states
  document.querySelectorAll('.nav-mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === newMode);
  });

  // Update navigation display
  $('navRemDist').textContent = `${modeRoute.distKm} km`;
  $('navRemTime').textContent = formatDuration(modeRoute.timeMins);
  $('navETA').textContent = modeRoute.etaStr;

  // Update route on map
  clearRoute();
  const modeColors = { driving: '#4285f4', walking: '#7B1FA2', cycling: '#00897B', transit: '#FF6D00' };
  routingControl = L.polyline(modeRoute.coords, {
    color: modeColors[newMode] || '#4285f4',
    weight: 6, opacity: 0.9, lineCap: 'round', lineJoin: 'round'
  }).addTo(map);

  // Update route steps
  routeSteps = modeRoute.steps;
  routeSteps._totalDist = modeRoute.distKm;
  routeSteps._totalTime = modeRoute.timeMins;
  routeSteps._eta = modeRoute.etaStr;
  routeSteps._coordinates = modeRoute.coords.map(c => ({ lat: c[0], lng: c[1] }));

  // Reset to first step
  currentStepIndex = 0;
  if (routeSteps.length > 0) {
    updateNavStep(0);
  } else {
    $('navStreet').textContent = `Head to destination`;
    $('navDistNext').textContent = `${modeRoute.distKm} km`;
    $('navIcon').innerHTML = '<i class="fas fa-arrow-up"></i>';
  }
}

function exitNavigation() {
  if (navWatchId !== null) {
    navigator.geolocation.clearWatch(navWatchId);
    navWatchId = null;
  }
  clearRoute();
  allModeRoutes = {};
  if (carMarker) {
    map.removeLayer(carMarker);
    carMarker = null;
  }
  setMode('normal');
  if (userLocation) map.setView(userLocation, 14);
}

// ============= GALLERY =============
function setupGallery(charger) {
  galleryIndex = 0;
  const slides = $('gallerySlides');
  const dots = $('galleryDots');
  const idx = charger._idx || 0;
  
  let imgs = [];
  // Use real photos if available from the API (limit to 5)
  if (charger.Media && charger.Media.length > 0) {
    imgs = charger.Media.slice(0, 5);
  } else {
    // Fallback to placeholders
    for (let i = 0; i < 3; i++) imgs.push(stationImages[(idx + i) % stationImages.length]);
  }
  
  charger._images = imgs;

  slides.innerHTML = imgs.map((src, i) =>
    `<div class="gallery-slide"><img src="${src}" alt="Station photo ${i+1}" loading="lazy" onerror="this.src='https://images.unsplash.com/photo-1593941707882-a5bba14938cb?auto=format&fit=crop&w=600&q=80'"></div>`
  ).join('');

  dots.innerHTML = imgs.map((_, i) =>
    `<div class="gallery-dot ${i===0?'active':''}" data-index="${i}"></div>`
  ).join('');

  dots.querySelectorAll('.gallery-dot').forEach(d => {
    d.addEventListener('click', () => {
      galleryIndex = parseInt(d.dataset.index);
      updateGalleryPos(charger);
    });
  });
  updateGalleryPos(charger);
}

function slideGallery(dir) {
  if (!selectedCharger?._images) return;
  galleryIndex = (galleryIndex + dir + selectedCharger._images.length) % selectedCharger._images.length;
  updateGalleryPos(selectedCharger);
}

function updateGalleryPos(ch) {
  $('gallerySlides').style.transform = `translateX(-${galleryIndex * 100}%)`;
  $('galleryCount').textContent = `${galleryIndex + 1} / ${ch._images.length}`;
  $('galleryDots').querySelectorAll('.gallery-dot').forEach((d, i) =>
    d.classList.toggle('active', i === galleryIndex)
  );
}

// ============= UTILITIES =============
function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function updateDistances() {
  if (!userLocation) return;
  chargersData.forEach(c => {
    const a = c.AddressInfo;
    c._distance = haversineDistance(userLocation[0], userLocation[1], a.Latitude, a.Longitude);
  });
}

function formatDistance(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

function formatDuration(mins) {
  if (mins < 1) return '< 1 min';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
}

function updateStationCount() {
  $('stationCountNum').textContent = chargersData.length;
}

function showLoading(msg) {
  loadingText.textContent = msg || 'Loading...';
  loadingOverlay.classList.remove('hidden');
}

function hideLoading() {
  loadingOverlay.classList.add('hidden');
}

function debounce(fn, delay) {
  let t;
  return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), delay); };
}