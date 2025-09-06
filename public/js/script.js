const socket = io();

// Initialize the map
const map = L.map("map").setView([0, 0], 2);

// Add tile layer to the map
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors'
}).addTo(map);

// Store markers for different users
const markers = {};

// Track user's own location
if (navigator.geolocation) {
    navigator.geolocation.watchPosition(
        (position) => {
            const { latitude, longitude } = position.coords;
            socket.emit("send-location", { latitude, longitude });
        },
        (error) => {
            console.error("Geolocation error:", error);
        },
        {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 5000,
        }
    );
} else {
    console.error("Geolocation is not supported by this browser.");
}

// Listen for location updates from server
socket.on("receive-location", function(data) {
    const { id, latitude, longitude } = data;
    
    // Update or create marker for this user
    if (markers[id]) {
        markers[id].setLatLng([latitude, longitude]);
    } else {
        markers[id] = L.marker([latitude, longitude]).addTo(map);
        
        // If this is the current user's first location, center the map
        if (id === socket.id) {
            map.setView([latitude, longitude], 15);
            markers[id].bindPopup("You are here").openPopup();
        } else {
            markers[id].bindPopup(`User: ${id.substring(0, 8)}...`);
        }
    }
});

// Handle user disconnections
socket.on("user-disconnected", function(id) {
    if (markers[id]) {
        map.removeLayer(markers[id]);
        delete markers[id];
    }
});