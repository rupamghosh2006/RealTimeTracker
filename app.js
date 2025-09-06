const express = require("express");
const app = express();

const http = require("http");
const path = require("path");

const socketio = require("socket.io");
const server = http.createServer(app);
const io = socketio(server);

app.set("view engine", "ejs");
app.use(express.static(path.join(__dirname, "public"))); // Fixed: should be app.use, not app.set

// Store connected users and their locations
const users = {};

io.on("connection", function(socket){
    console.log("User connected:", socket.id);
    
    // Handle location updates
    socket.on("send-location", function(data) {
        users[socket.id] = data;
        // Broadcast location to all connected clients
        io.emit("receive-location", {
            id: socket.id,
            latitude: data.latitude,
            longitude: data.longitude
        });
    });
    
    // Handle user disconnect
    socket.on("disconnect", function() {
        console.log("User disconnected:", socket.id);
        delete users[socket.id];
        // Tell all clients to remove this user's marker
        io.emit("user-disconnected", socket.id);
    });
});

app.get("/", function(req, res){
    res.render("index");
});

server.listen(3000, function() {
    console.log("Server running on port 3000");
});