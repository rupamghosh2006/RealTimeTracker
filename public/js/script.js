// Socket.IO connection with retry logic
const socket = io({
    transports: ['websocket', 'polling'],
    upgrade: true,
    rememberUpgrade: true,
    timeout: 20000,
    forceNew: false,
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000
});

// Map styles configuration
const mapStyles = {
    street: 'https://demotiles.maplibre.org/style.json',
    satellite: {
        version: 8,
        sources: {
            'satellite': {
                type: 'raster',
                tiles: [
                    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
                ],
                tileSize: 256,
                attribution: '© Esri'
            }
        },
        layers: [
            {
                id: 'satellite',
                type: 'raster',
                source: 'satellite'
            }
        ]
    },
    dark: {
        version: 8,
        sources: {
            'dark': {
                type: 'raster',
                tiles: [
                    'https://{a-c}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
                ],
                tileSize: 256,
                attribution: '© CARTO'
            }
        },
        layers: [
            {
                id: 'dark',
                type: 'raster',
                source: 'dark'
            }
        ]
    }
};

let currentStyleIndex = 0;
const styleNames = ['street', 'satellite', 'dark'];

// Initialize MapLibre GL JS map
const map = new maplibregl.Map({
    container: 'map',
    style: mapStyles.street,
    center: [0, 0],
    zoom: 2,
    bearing: 0,
    pitch: 0,
    antialias: true,
    attributionControl: true
});

// Tracking variables
const markers = {};
let userMarker = null;
let userAccuracyCircle = null;
let isLocationFound = false;
let trackingEnabled = true;
let watchId = null;

// Status and debug functions
function updateStatus(message, type = 'normal') {
    const statusEl = document.getElementById('status');
    if (statusEl) {
        statusEl.textContent = message;
        statusEl.className = 'status-indicator';
        if (type === 'success') statusEl.classList.add('active');
        if (type === 'error') statusEl.classList.add('error');
    }
    console.log('Status:', message);
}

function updateDebug(coords, accuracy, users = 0, connection = 'Unknown') {
    document.getElementById('debug-coords').textContent = coords ? 
        `Coordinates: ${coords.lng.toFixed(6)}, ${coords.lat.toFixed(6)}` : 
        'Coordinates: Not available';
    document.getElementById('debug-accuracy').textContent = accuracy ? 
        `Accuracy: ±${Math.round(accuracy)}m` : 
        'Accuracy: Unknown';
    document.getElementById('debug-users').textContent = `Connected users: ${users}`;
    document.getElementById('debug-connection').textContent = `Status: ${connection}`;
}

// Create custom marker elements
function createMarkerElement(isCurrentUser = false, accuracy = null) {
    const el = document.createElement('div');
    el.className = 'custom-marker';
    
    const color = isCurrentUser ? '#007bff' : '#dc3545';
    const size = isCurrentUser ? 16 : 12;
    
    el.innerHTML = `
        <div class="marker-dot ${isCurrentUser ? 'current' : 'other'}" style="
            width: ${size}px;
            height: ${size}px;
            background-color: ${color};
            border: 3px solid white;
            border-radius: 50%;
            box-shadow: 0 2px 8px rgba(0,0,0,0.3);
            ${isCurrentUser ? 'animation: pulse 2s infinite;' : ''}
        "></div>
        <style>
            .custom-marker {
                cursor: pointer;
            }
            @keyframes pulse {
                0% { box-shadow: 0 2px 8px rgba(0,0,0,0.3), 0 0 0 0 ${color}40; }
                70% { box-shadow: 0 2px 8px rgba(0,0,0,0.3), 0 0 0 12px ${color}00; }
                100% { box-shadow: 0 2px 8px rgba(0,0,0,0.3), 0 0 0 0 ${color}00; }
            }
        </style>
    `;
    
    return el;
}

// Geolocation functions
function initializeLocation() {
    updateStatus("🔍 Finding your location...");
    
    if (!navigator.geolocation) {
        updateStatus("❌ Geolocation not supported by this browser", 'error');
        return;
    }

    const geoOptions = {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000
    };

    // Get initial position
    navigator.geolocation.getCurrentPosition(
        onLocationSuccess,
        onLocationError,
        geoOptions
    );

    // Start continuous tracking
    if (trackingEnabled) {
        watchId = navigator.geolocation.watchPosition(
            onLocationUpdate,
            onLocationError,
            {
                ...geoOptions,
                maximumAge: 5000
            }
        );
    }
}

function onLocationSuccess(position) {
    const { latitude, longitude, accuracy, heading, speed } = position.coords;
    const timestamp = position.timestamp;
    
    console.log(`Location found: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`);
    console.log(`Accuracy: ${accuracy}m, Heading: ${heading}, Speed: ${speed}`);
    
    updateDebug({lng: longitude, lat: latitude}, accuracy);
    
    if (accuracy > 100000) {
        console.warn('Very poor accuracy detected, trying to get better fix...');
        updateStatus(`⚠️ Poor GPS signal (±${Math.round(accuracy/1000)}km) - Getting better fix...`, 'error');
        getBetterLocationFix();
        return;
    } else if (accuracy > 10000) {
        updateStatus(`⚠️ Rough location (±${Math.round(accuracy/1000)}km) - Still improving...`);
    } else if (accuracy > 1000) {
        updateStatus(`📍 Location found (±${Math.round(accuracy/1000)}km accuracy)`);
    } else {
        updateStatus(`📍 Accurate location! (±${Math.round(accuracy)}m)`, 'success');
    }
    
    // Center map on user location if first time
    if (!isLocationFound) {
        let zoomLevel = 16;
        if (accuracy > 10000) zoomLevel = 10;
        else if (accuracy > 5000) zoomLevel = 12;
        else if (accuracy > 1000) zoomLevel = 14;
        else if (accuracy > 100) zoomLevel = 15;
        
        map.flyTo({
            center: [longitude, latitude],
            zoom: zoomLevel,
            duration: 2000
        });
        isLocationFound = true;
    }
    
    // Update user marker
    updateUserMarker(longitude, latitude, accuracy);
    
    // Send to server
    socket.emit("send-location", {
        latitude: latitude,
        longitude: longitude,
        accuracy: accuracy,
        heading: heading,
        speed: speed,
        timestamp: timestamp
    });
}

function onLocationUpdate(position) {
    if (!trackingEnabled) return;
    onLocationSuccess(position);
}

function onLocationError(error) {
    let message = "";
    
    switch(error.code) {
        case error.PERMISSION_DENIED:
            message = "❌ Location access denied. Please allow location access and refresh the page.";
            break;
        case error.POSITION_UNAVAILABLE:
            message = "❌ Location information is unavailable. Try moving to an area with better GPS signal.";
            break;
        case error.TIMEOUT:
            message = "⏱️ Location request timed out. Retrying...";
            setTimeout(() => initializeLocation(), 3000);
            return;
        default:
            message = "❌ An unknown error occurred while retrieving location.";
            break;
    }
    
    updateStatus(message, 'error');
    console.error('Geolocation error:', error);
}

function getBetterLocationFix() {
    console.log('Attempting to get better location fix...');
    let attemptCount = 0;
    const maxAttempts = 5;
    
    function tryBetterFix() {
        attemptCount++;
        console.log(`Location fix attempt ${attemptCount}/${maxAttempts}`);
        
        updateStatus(`🎯 Improving location accuracy... (${attemptCount}/${maxAttempts})`);
        
        navigator.geolocation.getCurrentPosition(
            function(position) {
                const accuracy = position.coords.accuracy;
                console.log(`Fix attempt ${attemptCount} - Accuracy: ${accuracy}m`);
                
                if (accuracy < 50 || attemptCount >= maxAttempts) {
                    onLocationSuccess(position);
                } else {
                    setTimeout(tryBetterFix, 2000);
                }
            },
            function(error) {
                console.error(`Fix attempt ${attemptCount} failed:`, error);
                if (attemptCount < maxAttempts) {
                    setTimeout(tryBetterFix, 2000);
                } else {
                    updateStatus("❌ Could not improve accuracy", 'error');
                }
            },
            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 1000
            }
        );
    }
    
    tryBetterFix();
}

function updateUserMarker(lng, lat, accuracy) {
    // Remove existing user marker and accuracy circle
    if (userMarker) {
        userMarker.remove();
    }
    if (userAccuracyCircle) {
        map.removeLayer('user-accuracy-circle');
        map.removeSource('user-accuracy-source');
        userAccuracyCircle = null;
    }
    
    // Create new user marker
    const el = createMarkerElement(true, accuracy);
    userMarker = new maplibregl.Marker(el)
        .setLngLat([lng, lat])
        .setPopup(new maplibregl.Popup().setHTML(`
            <div style="font-size: 13px;">
                <strong>📍 Your Location</strong><br>
                <strong>Lat:</strong> ${lat.toFixed(6)}<br>
                <strong>Lng:</strong> ${lng.toFixed(6)}<br>
                <strong>Accuracy:</strong> ±${Math.round(accuracy)}m
            </div>
        `))
        .addTo(map);
    
    // Add accuracy circle if reasonable accuracy
    if (accuracy && accuracy < 10000) {
        const circleColor = accuracy < 100 ? '#28a745' : accuracy < 1000 ? '#ffc107' : '#dc3545';
        
        // Add accuracy circle source and layer
        map.addSource('user-accuracy-source', {
            type: 'geojson',
            data: {
                type: 'Feature',
                geometry: {
                    type: 'Point',
                    coordinates: [lng, lat]
                }
            }
        });
        
        map.addLayer({
            id: 'user-accuracy-circle',
            type: 'circle',
            source: 'user-accuracy-source',
            paint: {
                'circle-radius': {
                    stops: [
                        [0, 0],
                        [20, accuracy * 0.01] // Approximate conversion for circle radius
                    ]
                },
                'circle-color': circleColor,
                'circle-opacity': 0.1,
                'circle-stroke-color': circleColor,
                'circle-stroke-width': 2,
                'circle-stroke-opacity': 0.5
            }
        });
        
        userAccuracyCircle = true;
    }
}

// Socket event handlers
socket.on("receive-location", function(data) {
    const { id, latitude, longitude, accuracy } = data;
    
    if (id === socket.id) return; // Skip own location
    
    console.log('Received location from user:', id, latitude, longitude);
    
    if (markers[id]) {
        // Update existing marker
        markers[id].setLngLat([longitude, latitude]);
    } else {
        // Create new marker for other user
        const el = createMarkerElement(false);
        markers[id] = new maplibregl.Marker(el)
            .setLngLat([longitude, latitude])
            .setPopup(new maplibregl.Popup().setHTML(`
                <div style="font-size: 13px;">
                    <strong>👤 Other User</strong><br>
                    <strong>ID:</strong> ${id.substring(0, 8)}...<br>
                    <strong>Lat:</strong> ${latitude.toFixed(6)}<br>
                    <strong>Lng:</strong> ${longitude.toFixed(6)}
                </div>
            `))
            .addTo(map);
    }
});

socket.on("user-disconnected", function(id) {
    console.log(`User ${id} disconnected`);
    if (markers[id]) {
        markers[id].remove();
        delete markers[id];
    }
});

socket.on("user-count", function(count) {
    updateDebug(null, null, count);
});

socket.on('connect', function() {
    console.log('Connected to server:', socket.id);
    updateStatus("🔗 Connected, getting location...");
    updateDebug(null, null, 0, 'Connected');
});

socket.on('disconnect', function() {
    console.log('Disconnected from server');
    updateStatus("❌ Disconnected", 'error');
    updateDebug(null, null, 0, 'Disconnected');
});

// Map control handlers
document.getElementById('center-location').addEventListener('click', function() {
    if (userMarker) {
        const lngLat = userMarker.getLngLat();
        map.flyTo({
            center: [lngLat.lng, lngLat.lat],
            zoom: 16,
            duration: 1500
        });
    } else {
        updateStatus("📍 Location not found yet", 'error');
    }
});

document.getElementById('toggle-tracking').addEventListener('click', function() {
    trackingEnabled = !trackingEnabled;
    const btn = this;
    
    if (trackingEnabled) {
        btn.textContent = '⏸️';
        btn.title = 'Pause tracking';
        updateStatus("▶️ Tracking resumed", 'success');
        if (!watchId) {
            watchId = navigator.geolocation.watchPosition(
                onLocationUpdate,
                onLocationError,
                {
                    enableHighAccuracy: true,
                    timeout: 10000,
                    maximumAge: 5000
                }
            );
        }
    } else {
        btn.textContent = '▶️';
        btn.title = 'Resume tracking';
        updateStatus("⏸️ Tracking paused");
        if (watchId) {
            navigator.geolocation.clearWatch(watchId);
            watchId = null;
        }
    }
});

document.getElementById('clear-markers').addEventListener('click', function() {
    // Clear other user markers
    Object.values(markers).forEach(marker => marker.remove());
    Object.keys(markers).forEach(key => delete markers[key]);
    updateStatus("🗑️ Cleared all user markers");
});

document.getElementById('toggle-style').addEventListener('click', function() {
    currentStyleIndex = (currentStyleIndex + 1) % styleNames.length;
    const styleName = styleNames[currentStyleIndex];
    
    map.setStyle(mapStyles[styleName]);
    updateStatus(`🗺️ Switched to ${styleName} style`);
    
    this.textContent = styleName === 'street' ? '🗺️' : 
                      styleName === 'satellite' ? '🛰️' : '🌙';
});

// Initialize when map is loaded
map.on('load', function() {
    console.log('Map loaded successfully');
    
    // Add map click handler for manual location setting
    map.on('click', function(e) {
        if (!userMarker) {
            const lng = e.lngLat.lng;
            const lat = e.lngLat.lat;
            
            console.log('Manual location set:', lat, lng);
            updateUserMarker(lng, lat, 1000);
            updateStatus("📍 Manual location set", 'success');
            updateDebug({lng, lat}, 'Manual');
            
            socket.emit("send-location", {
                latitude: lat,
                longitude: lng,
                accuracy: 1000,
                manual: true
            });
        }
    });
});

// Start location tracking when everything is ready
console.log('=== MAPLIBRE LOCATION TRACKER STARTING ===');
console.log('Browser:', navigator.userAgent);
console.log('HTTPS:', window.location.protocol === 'https:');
console.log('Geolocation available:', !!navigator.geolocation);

// Initialize location tracking
setTimeout(() => {
    updateStatus("🚀 Starting location detection...");
    initializeLocation();
}, 500);