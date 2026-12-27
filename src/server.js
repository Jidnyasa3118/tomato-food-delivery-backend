import "dotenv/config";

import http from "http";
import { Server } from "socket.io";

import app from "./app.js";
import { startRiderPresenceJob } from "./jobs/riderPresence.job.js";
import { registerOrderTrackingSocket } from "./sockets/orderTracking.socket.js";

// Create HTTP server
const httpServer = http.createServer(app);

// Initialize Socket.IO
const io = new Server(httpServer, {
    cors: {
        origin: process.env.CLIENT_URL || "*",
        methods: ["GET", "POST"]
    }
});

// Make Socket.IO accessible inside Express controllers
app.set("io", io);

// Register order tracking socket events
registerOrderTrackingSocket(io);

// Start server
const PORT = process.env.PORT || 5000;

httpServer.listen(PORT, () => {
    console.log(`Tomato Backend running on port ${PORT}`);
    console.log("Socket.IO initialized successfully");

    startRiderPresenceJob();
});