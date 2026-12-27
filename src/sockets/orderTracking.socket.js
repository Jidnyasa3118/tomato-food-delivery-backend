import jwt from "jsonwebtoken";
import { z } from "zod";

import prisma from "../config/prisma.js";
import { calculateETA } from "../utils/eta.js";

// Authenticate Socket.IO connections
export const registerOrderTrackingSocket = (io) => {

    // Verify JWT token
    io.use((socket, next) => {
        try {
            const token = socket.handshake.auth?.token;

            if (!token) {
                return next(new Error("Authentication token required"));
            }

            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            socket.user = {
                id: decoded.id,
                role: decoded.role
            };

            next();

        } catch (error) {
            next(new Error("Invalid or expired token"));
        }
    });

    // Handle authenticated connections
    io.on("connection", (socket) => {

        console.log("Authenticated user connected:", socket.user.id);

        // Join an order tracking room
        socket.on("order:join", async (data, callback) => {

            try {
                const schema = z.object({
                    orderId: z.string().uuid()
                });

                const validation = schema.safeParse(data);

                if (!validation.success) {
                    return callback?.({
                        success: false,
                        message: "Invalid order ID"
                    });
                }

                const { orderId } = validation.data;

                // Fetch order details
                const order = await prisma.order.findUnique({
                    where: { id: orderId },
                    include: {
                        restaurant: true,
                        assignments: {
                            where: { status: "ACTIVE" },
                            include: {
                                rider: true
                            }
                        }
                    }
                });

                if (!order) {
                    return callback?.({
                        success: false,
                        message: "Order not found"
                    });
                }

                const user = socket.user;

                // Check user authorization
                const isCustomer = order.customerId === user.id;

                const isRestaurant =
                    order.restaurant.userId === user.id;

                const isAssignedRider =
                    order.assignments.some(
                        assignment =>
                            assignment.rider.userId === user.id
                    );

                const isAdmin = user.role === "ADMIN";

                if (
                    !isCustomer &&
                    !isRestaurant &&
                    !isAssignedRider &&
                    !isAdmin
                ) {
                    return callback?.({
                        success: false,
                        message: "You are not authorized to track this order"
                    });
                }

                // Join the order tracking room
socket.join(`order:${orderId}`);

// Get active rider assignment
const activeAssignment = order.assignments[0];

let trackingInfo = {
    orderId: order.id,
    status: order.status,
    rider: null,
    eta: null
};

// If a rider is assigned, include current location and ETA
if (activeAssignment) {
    const rider = activeAssignment.rider;

    if (rider.lat != null && rider.lng != null) {

        const eta = calculateETA(
            rider.lat,
            rider.lng,
            order.deliveryLat,
            order.deliveryLng
        );

        trackingInfo.rider = {
            riderId: rider.id,
            location: {
                lat: rider.lat,
                lng: rider.lng
            }
        };

        trackingInfo.eta = eta;
    }
}

// Send initial tracking information
callback?.({
    success: true,
    message: "Joined order tracking room successfully",
    tracking: trackingInfo
});

            } catch (error) {

                console.error("Order tracking socket error:", error);

                callback?.({
                    success: false,
                    message: "Unable to join order tracking room"
                });

            }

        });

        socket.on("disconnect", () => {
            console.log("User disconnected:", socket.user.id);
        });

    });

};