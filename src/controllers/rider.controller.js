import prisma from "../config/prisma.js";
import { z } from "zod";
import redis from "../config/redis.js";
import { calculateETA } from "../utils/eta.js";

// UPDATE RIDER AVAILABILITY
export const updateAvailability = async (req, res) => {
    try {
        const schema = z.object({
            isOnline: z.boolean()
        });

        const validation = schema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "isOnline must be true or false"
            });
        }

        const rider = await prisma.rider.findUnique({
            where: { userId: req.user.id }
        });

        if (!rider) {
            return res.status(404).json({
                success: false,
                message: "Rider profile not found"
            });
        }

        const updatedRider = await prisma.rider.update({
            where: { id: rider.id },
            data: {
                isOnline: validation.data.isOnline,
                lastSeenAt: validation.data.isOnline ? new Date() : null
            }
        });

        return res.status(200).json({
            success: true,
            message: updatedRider.isOnline
                ? "Rider is now online"
                : "Rider is now offline",
            rider: updatedRider
        });

    } catch (error) {
        console.error("Availability error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update availability"
        });
    }
};


// UPDATE RIDER LOCATION
export const updateRiderLocation = async (req, res) => {
    try {
        const locationSchema = z.object({
            lat: z.number().min(-90).max(90),
            lng: z.number().min(-180).max(180)
        });

        const validation = locationSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid latitude or longitude"
            });
        }

        const rider = await prisma.rider.findUnique({
            where: { id: req.params.id }
        });

        if (!rider) {
            return res.status(404).json({
                success: false,
                message: "Rider not found"
            });
        }

        if (rider.userId !== req.user.id) {
            return res.status(403).json({
                success: false,
                message: "You can only update your own location"
            });
        }

        // Update rider location in PostgreSQL
        const updatedRider = await prisma.rider.update({
            where: { id: rider.id },
            data: {
                lat: validation.data.lat,
                lng: validation.data.lng,
                lastSeenAt: new Date(),
                isOnline: true
            }
        });

        // Update rider location in Redis GEO
        await redis.geoadd(
            "riders:locations",
            updatedRider.lng,
            updatedRider.lat,
            rider.id
        );

        // Find rider's active assignments
        const activeAssignments = await prisma.assignment.findMany({
            where: {
                riderId: rider.id,
                status: "ACTIVE"
            },
            include: {
                order: {
                    select: {
                        id: true,
                        deliveryLat: true,
                        deliveryLng: true,
                        status: true
                    }
                }
            }
        });

        // Get Socket.IO instance
        const io = req.app.get("io");

        // Calculate ETA and broadcast updates
        for (const assignment of activeAssignments) {

            const order = assignment.order;

            // Skip orders without valid customer coordinates
            if (
                order.deliveryLat == null ||
                order.deliveryLng == null
            ) {
                continue;
            }

            const eta = calculateETA(
                updatedRider.lat,
                updatedRider.lng,
                order.deliveryLat,
                order.deliveryLng
            );

            if (!eta) continue;

            // Send rider location and ETA to order tracking room
            io.to(`order:${order.id}`).emit(
                "rider:location_updated",
                {
                    orderId: order.id,
                    riderId: rider.id,

                    location: {
                        lat: updatedRider.lat,
                        lng: updatedRider.lng
                    },

                    distanceKm: eta.distanceKm,
                    etaMinutes: eta.etaMinutes,
                    estimatedArrivalAt: eta.estimatedArrivalAt,

                    updatedAt: updatedRider.lastSeenAt
                }
            );
        }

        return res.status(200).json({
            success: true,
            message: "Rider location and ETA updated successfully",
            location: {
                lat: updatedRider.lat,
                lng: updatedRider.lng,
                lastSeenAt: updatedRider.lastSeenAt
            }
        });

    } catch (error) {
        console.error("Location update error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update rider location"
        });
    }
};

// FIND NEARBY RIDERS
export const getNearbyRiders = async (req, res) => {
    try {
        const schema = z.object({
            lat: z.coerce.number().min(-90).max(90),
            lng: z.coerce.number().min(-180).max(180),
            radius: z.coerce.number().positive().default(5)
        });

        const validation = schema.safeParse(req.query);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid location parameters"
            });
        }

        const { lat, lng, radius } = validation.data;

        const nearbyRiders = await redis.geosearch(
            "riders:locations",
            "FROMLONLAT",
            lng,
            lat,
            "BYRADIUS",
            radius,
            "km",
            "ASC",
            "WITHDIST"
        );

        const riderIds = nearbyRiders.map(item => item[0]);

        const riders = await prisma.rider.findMany({
            where: {
                id: { in: riderIds },
                isOnline: true,
                lastSeenAt: {
                    gte: new Date(Date.now() - 60 * 1000)
                }
            }
        });

        return res.status(200).json({
            success: true,
            count: riders.length,
            riders
        });

    } catch (error) {
        console.error("Nearby riders error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to find nearby riders"
        });
    }
};

// GET RIDER OFFERS
export const getRiderOffers = async (req, res) => {
    try {
        const { id } = req.params;

        // 1. Find rider profile
        const rider = await prisma.rider.findUnique({
            where: { id }
        });

        if (!rider) {
            return res.status(404).json({
                success: false,
                message: "Rider not found"
            });
        }

        // 2. Verify rider ownership
        if (rider.userId !== req.user.id) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to view these offers"
            });
        }

        // 3. Mark expired offers as EXPIRED
        const expiredOffers = await prisma.deliveryOffer.updateMany({
            where: {
                riderId: id,
                status: "PENDING",
                expiresAt: {
                    lte: new Date()
                }
            },
            data: {
                status: "EXPIRED"
            }
        });

        console.log("Expired offers updated:", expiredOffers.count);

        // 4. Fetch active pending offers
        const offers = await prisma.deliveryOffer.findMany({
            where: {
                riderId: id,
                status: "PENDING",
                expiresAt: {
                    gt: new Date()
                }
            },
            select: {
                id: true,
                orderId: true,
                status: true,
                expiresAt: true,
                createdAt: true
            },
            orderBy: {
                createdAt: "desc"
            }
        });

        return res.status(200).json({
            success: true,
            offers: offers.map(offer => ({
                offer_id: offer.id,
                order_id: offer.orderId,
                status: offer.status,
                expires_at: offer.expiresAt
            }))
        });

    } catch (error) {
        console.error("Get rider offers error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch rider offers"
        });
    }
};

// ACCEPT RIDER OFFER
export const acceptRiderOffer = async (req, res) => {
    try {
        const { id, offerId } = req.params;

        // 1. Find rider
        const rider = await prisma.rider.findUnique({
            where: { id }
        });

        if (!rider) {
            return res.status(404).json({
                success: false,
                message: "Rider not found"
            });
        }

        // 2. Verify rider ownership
        if (rider.userId !== req.user.id) {
            return res.status(403).json({
                success: false,
                message: "You cannot accept another rider's offer"
            });
        }

        // 3. Find offer
        const offer = await prisma.deliveryOffer.findUnique({
            where: { id: offerId }
        });

        if (!offer || offer.riderId !== id) {
            return res.status(404).json({
                success: false,
                message: "Offer not found"
            });
        }

        // 4. Check offer status
        if (offer.status !== "PENDING") {
            return res.status(400).json({
                success: false,
                message: "Offer is no longer available"
            });
        }

        if (offer.expiresAt <= new Date()) {
            await prisma.deliveryOffer.update({
                where: { id: offerId },
                data: { status: "EXPIRED" }
            });

            return res.status(400).json({
                success: false,
                message: "Offer has expired"
            });
        }

        // 5. Accept offer using a database transaction
        const result = await prisma.$transaction(async (tx) => {

            // Lock the order and rider rows to prevent concurrent acceptance
            await tx.$queryRaw`
                SELECT id FROM "Order"
                WHERE id = ${offer.orderId}::uuid
                FOR UPDATE
            `;

            await tx.$queryRaw`
                SELECT id FROM "Rider"
                WHERE id = ${id}::uuid
                FOR UPDATE
            `;

            // Recheck offer after acquiring locks
            const currentOffer = await tx.deliveryOffer.findUnique({
                where: { id: offerId }
            });

            if (
                !currentOffer ||
                currentOffer.status !== "PENDING" ||
                currentOffer.expiresAt <= new Date()
            ) {
                throw new Error("OFFER_UNAVAILABLE");
            }

            // Check order
            const order = await tx.order.findUnique({
                where: { id: offer.orderId },
                include: { payment: true }
            });

            if (!order || order.status !== "READY") {
                throw new Error("ORDER_NOT_AVAILABLE");
            }

            if (order.payment?.status !== "SUCCEEDED") {
                throw new Error("PAYMENT_NOT_COMPLETED");
            }

            // Check rider availability
            const currentRider = await tx.rider.findUnique({
                where: { id }
            });

            if (
                !currentRider ||
                !currentRider.isOnline ||
                !currentRider.lastSeenAt ||
                currentRider.lastSeenAt < new Date(Date.now() - 60000)
            ) {
                throw new Error("RIDER_OFFLINE");
            }

            // Check rider capacity
            const activeAssignments = await tx.assignment.count({
                where: {
                    riderId: id,
                    status: "ACTIVE"
                }
            });

            if (activeAssignments >= currentRider.capacity) {
                throw new Error("RIDER_CAPACITY_FULL");
            }

            // Check whether order is already assigned
            const existingAssignment = await tx.assignment.findFirst({
                where: {
                    orderId: offer.orderId,
                    status: "ACTIVE"
                }
            });

            if (existingAssignment) {
                throw new Error("ORDER_ALREADY_ASSIGNED");
            }

            // Change offer status only if it is still pending
            const updatedOffer = await tx.deliveryOffer.updateMany({
                where: {
                    id: offerId,
                    status: "PENDING",
                    expiresAt: { gt: new Date() }
                },
                data: {
                    status: "ACCEPTED"
                }
            });

            if (updatedOffer.count !== 1) {
                throw new Error("OFFER_UNAVAILABLE");
            }

            // Create active assignment
            const assignment = await tx.assignment.create({
                data: {
                    orderId: offer.orderId,
                    riderId: id,
                    status: "ACTIVE"
                }
            });

            // Cancel other pending offers for this order
            await tx.deliveryOffer.updateMany({
                where: {
                    orderId: offer.orderId,
                    id: { not: offerId },
                    status: "PENDING"
                },
                data: {
                    status: "CANCELLED"
                }
            });

            return assignment;
        }, {
            isolationLevel: "Serializable"
        });

        return res.status(200).json({
            success: true,
            message: "Order accepted successfully",
            assignment
        });

    } catch (error) {
        console.error("Accept offer error:", error);

        const errors = {
            OFFER_UNAVAILABLE: "Offer is no longer available or has expired",
            ORDER_NOT_AVAILABLE: "Order is not available for assignment",
            PAYMENT_NOT_COMPLETED: "Payment has not been completed",
            RIDER_OFFLINE: "You must be online with an active location",
            RIDER_CAPACITY_FULL: "Your delivery capacity is full",
            ORDER_ALREADY_ASSIGNED: "This order has already been assigned"
        };

        if (errors[error.message]) {
            return res.status(409).json({
                success: false,
                message: errors[error.message]
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to accept offer"
        });
    }
};