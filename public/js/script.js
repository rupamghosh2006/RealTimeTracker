const socket = io();

// Initialize map
const map = L.map("map").setView([0, 0], 2);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors'
}).addTo(map);

const markers = {};
let userMarker = null;

// Debug functions
function updateDebug(coords, accuracy, users = 0) {
    document.getElementById('debug-coords').textContent = coords ? `Coordinates: ${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}` : 'Coordinates: Not available';
    document.getElementById('debug-accuracy').textContent = accuracy ? `Accuracy: ±${Math.round(accuracy)}m` : 'Accuracy: Unknown';
    document.getElementById('debug-users').textContent = `Connected users: ${users}`;
}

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

// Test if geolocation is available
function testGeolocation() {
    console.log('Testing geolocation support...');
    updateStatus("🔍 Checking location support...");
    
    if (!navigator.geolocation) {
        updateStatus("❌ Geolocation not supported", 'error');
        console.error('Geolocation is not supported by this browser');
        return false;
    }
    
    console.log('Geolocation is supported');
    updateStatus("✅ Geolocation supported, requesting permission...");
    return true;
}

// Simple location request
function getLocation() {
    if (!testGeolocation()) return;
    
    console.log('Requesting location with basic options...');
    
    navigator.geolocation.getCurrentPosition(
        function(position) {
            console.log('SUCCESS: Location received!', position);
            
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            const accuracy = position.coords.accuracy;
            
            console.log(`Latitude: ${lat}`);
            console.log(`Longitude: ${lng}`);
            console.log(`Accuracy: ${accuracy} meters`);
            
            updateStatus(`📍 Location found! (±${Math.round(accuracy)}m)`, 'success');
            updateDebug({lat, lng}, accuracy);
            
            // Update map
            map.setView([lat, lng], 16);
            
            // Add marker
            if (userMarker) {
                map.removeLayer(userMarker);
            }
            
            userMarker = L.marker([lat, lng])
                .addTo(map)
                .bindPopup(`Your location<br>Lat: ${lat.toFixed(6)}<br>Lng: ${lng.toFixed(6)}<br>Accuracy: ±${Math.round(accuracy)}m`)
                .openPopup();
            
            // Send to server
            socket.emit("send-location", {
                latitude: lat,
                longitude: lng,
                accuracy: accuracy
            });
            
            // Start watching for updates
            startWatching();
        },
        function(error) {
            console.error('ERROR: Location request failed', error);
            
            let message;
            switch(error.code) {
                case error.PERMISSION_DENIED:
                    message = "❌ Location permission denied. Please allow location access and refresh.";
                    console.error('User denied the request for Geolocation.');
                    break;
                case error.POSITION_UNAVAILABLE:
                    message = "❌ Location information unavailable.";
                    console.error('Location information is unavailable.');
                    break;
                case error.TIMEOUT:
                    message = "⏱️ Location request timed out. Trying again...";
                    console.error('The request to get user location timed out.');
                    // Try again with less strict settings
                    setTimeout(() => getLocationLowAccuracy(), 2000);
                    return;
                default:
                    message = "❌ Unknown error occurred.";
                    console.error('An unknown error occurred.');
                    break;
            }
            
            updateStatus(message, 'error');
            updateDebug(null, null);
        },
        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0
        }
    );
}

// Fallback with lower accuracy
function getLocationLowAccuracy() {
    console.log('Trying with lower accuracy settings...');
    updateStatus("🔄 Retrying with basic GPS...");
    
    navigator.geolocation.getCurrentPosition(
        function(position) {
            console.log('SUCCESS with low accuracy:', position);
            
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            const accuracy = position.coords.accuracy;
            
            updateStatus(`📍 Location found (basic GPS) (±${Math.round(accuracy)}m)`, 'success');
            updateDebug({lat, lng}, accuracy);
            
            map.setView([lat, lng], 14);
            
            if (userMarker) {
                map.removeLayer(userMarker);
            }
            
            userMarker = L.marker([lat, lng])
                .addTo(map)
                .bindPopup(`Your location (basic GPS)<br>Lat: ${lat.toFixed(6)}<br>Lng: ${lng.toFixed(6)}<br>Accuracy: ±${Math.round(accuracy)}m`)
                .openPopup();
            
            socket.emit("send-location", {
                latitude: lat,
                longitude: lng,
                accuracy: accuracy
            });
        },
        function(error) {
            console.error('Even low accuracy failed:', error);
            updateStatus("❌ Could not get location at all", 'error');
            
            // Show manual location option
            showManualLocationOption();
        },
        {
            enableHighAccuracy: false,
            timeout: 15000,
            maximumAge: 60000
        }
    );
}

// Manual location input as last resort
function showManualLocationOption() {
    const popup = L.popup()
        .setLatLng([0, 0])
        .setContent(`
            <div>
                <p><strong>Can't get your location automatically</strong></p>
                <p>Click anywhere on the map to set your location manually</p>
            </div>
        `)
        .openOn(map);
    
    map.on('click', function(e) {
        const lat = e.latlng.lat;
        const lng = e.latlng.lng;
        
        console.log('Manual location set:', lat, lng);
        
        if (userMarker) {
            map.removeLayer(userMarker);
        }
        
        userMarker = L.marker([lat, lng])
            .addTo(map)
            .bindPopup(`Manual location<br>Lat: ${lat.toFixed(6)}<br>Lng: ${lng.toFixed(6)}`)
            .openPopup();
        
        updateStatus("📍 Manual location set", 'success');
        updateDebug({lat, lng}, 'Manual');
        
        socket.emit("send-location", {
            latitude: lat,
            longitude: lng,
            accuracy: 1000, // Large accuracy for manual location
            manual: true
        });
        
        map.off('click'); // Remove click handler
        popup.remove(); // Remove popup
    });
}

// Start continuous tracking with improved accuracy checking
function startWatching() {
    console.log('Starting continuous location tracking...');
    
    navigator.geolocation.watchPosition(
        function(position) {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            const accuracy = position.coords.accuracy;
            
            // Only update if accuracy is reasonable or better than before
            const currentAccuracy = parseFloat(document.getElementById('debug-accuracy').textContent.match(/\d+/)?.[0] || '999999');
            
            if (accuracy < currentAccuracy * 1.5) { // Only update if significantly better or similar accuracy
                console.log('Location update (good accuracy):', lat, lng, accuracy);
                
                updateDebug({lat, lng}, accuracy);
                
                if (userMarker) {
                    userMarker.setLatLng([lat, lng]);
                    userMarker.setPopupContent(`Your location<br>Lat: ${lat.toFixed(6)}<br>Lng: ${lng.toFixed(6)}<br>Accuracy: ±${accuracy > 1000 ? Math.round(accuracy/1000) + 'km' : Math.round(accuracy) + 'm'}`);
                }
                
                socket.emit("send-location", {
                    latitude: lat,
                    longitude: lng,
                    accuracy: accuracy
                });
            } else {
                console.log('Skipping location update - poor accuracy:', accuracy);
            }
        },
        function(error) {
            console.warn('Watch position error:', error);
        },
        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 5000  // Allow slightly older readings to avoid constant poor updates
        }
    );
}

// Handle incoming locations from other users
socket.on("receive-location", function(data) {
    const { id, latitude, longitude } = data;
    
    if (id === socket.id) return; // Skip own location
    
    console.log('Received location from user:', id, latitude, longitude);
    
    if (markers[id]) {
        markers[id].setLatLng([latitude, longitude]);
    } else {
        markers[id] = L.marker([latitude, longitude], {
            icon: L.icon({
                iconUrl: 'data:image/svg+xml;base64,' + btoa(`
                    <svg width="25" height="41" viewBox="0 0 25 41" xmlns="http://www.w3.org/2000/svg">
                        <path d="M12.5 0C5.596 0 0 5.596 0 12.5c0 12.5 12.5 28.5 12.5 28.5s12.5-16 12.5-28.5C25 5.596 19.404 0 12.5 0z" fill="#dc3545"/>
                        <circle cx="12.5" cy="12.5" r="5" fill="white"/>
                    </svg>
                `),
                iconSize: [25, 41],
                iconAnchor: [12, 41]
            })
        }).addTo(map);
        
        markers[id].bindPopup(`Other user<br>ID: ${id.substring(0, 8)}...`);
    }
});

socket.on("user-disconnected", function(id) {
    if (markers[id]) {
        map.removeLayer(markers[id]);
        delete markers[id];
    }
});

socket.on("user-count", function(count) {
    updateDebug(null, null, count);
});

// Connection status
socket.on('connect', function() {
    console.log('Connected to server:', socket.id);
    updateStatus("🔗 Connected, getting location...");
});

socket.on('disconnect', function() {
    console.log('Disconnected from server');
    updateStatus("❌ Disconnected", 'error');
});

// Start everything
console.log('=== LOCATION TRACKER STARTING ===');
console.log('Browser:', navigator.userAgent);
console.log('HTTPS:', window.location.protocol === 'https:');
console.log('Geolocation available:', !!navigator.geolocation);

// Wait a moment then start
setTimeout(() => {
    updateStatus("🚀 Starting location detection...");
    getLocation();
}, 500);