import "dotenv/config";
import { Worker } from "bullmq";
import redis from "../config/redis.js";
import prisma from "../config/prisma.js";
import { offerExpiryQueue } from "../queues/offerExpiry.queue.js";

const dispatchWorker = new Worker(
    "rider-dispatch",

    async (job) => {
        const { orderId } = job.data;

        console.log("Processing dispatch job...");
        console.log("Job ID:", job.id);
        console.log("Order ID:", orderId);

        // STEP 1: Get order and restaurant location
        const order = await prisma.order.findUnique({
            where: { id: orderId },
            include: {
                restaurant: true,
                payment: true
            }
        });

        if (!order) {
            throw new Error("Order not found");
        }

        if (order.status !== "READY") {
            throw new Error("Order is not READY for dispatch");
        }

        if (!order.payment || order.payment.status !== "SUCCEEDED") {
            throw new Error("Order payment is not successful");
        }

        const { lat, lng } = order.restaurant;

        if (lat == null || lng == null) {
            throw new Error("Restaurant location is missing");
        }

        // STEP 2: Check whether an active offer already exists
        const existingOffer = await prisma.deliveryOffer.findFirst({
            where: {
                orderId,
                status: "PENDING",
                expiresAt: {
                    gt: new Date()
                }
            }
        });

        if (existingOffer) {
            console.log("An active delivery offer already exists.");
            return {
                success: true,
                message: "Active offer already exists",
                offerId: existingOffer.id
            };
        }

        // STEP 3: Find nearby riders using Redis GEO
        const nearbyRiders = await redis.geosearch(
            "riders:locations",
            "FROMLONLAT",
            lng,
            lat,
            "BYRADIUS",
            5,
            "km",
            "ASC",
            "WITHDIST"
        );

        if (!nearbyRiders.length) {
            console.log("No riders found nearby.");

            return {
                success: false,
                message: "No nearby riders available"
            };
        }

        console.log("Nearby riders found:", nearbyRiders.length);

        // STEP 4: Get previously offered rider IDs
        const previousOffers = await prisma.deliveryOffer.findMany({
            where: { orderId },
            select: { riderId: true }
        });

        const alreadyOfferedRiders = new Set(
            previousOffers.map(offer => offer.riderId)
        );

        // STEP 5: Get eligible riders from PostgreSQL
        const riderIds = nearbyRiders
            .map(rider => rider[0])
            .filter(id => !alreadyOfferedRiders.has(id));

        const now = new Date();
        const activeSince = new Date(Date.now() - 60 * 1000);

        const riders = await prisma.rider.findMany({
            where: {
                id: { in: riderIds },
                isOnline: true,
                lastSeenAt: { gte: activeSince }
            },
            include: {
                assignments: {
                    where: {
                        status: "ACTIVE"
                    }
                }
            }
        });

        // STEP 6: Filter riders by available capacity
        const eligibleRiders = riders
            .filter(rider =>
                rider.assignments.length < rider.capacity
            )
            .map(rider => {
                const location = nearbyRiders.find(
                    item => item[0] === rider.id
                );

                return {
                    ...rider,
                    distance: Number(location[1])
                };
            })
            .sort((a, b) => a.distance - b.distance);

        if (!eligibleRiders.length) {
            console.log("No eligible riders with available capacity.");

            return {
                success: false,
                message: "No eligible riders available"
            };
        }

        // STEP 7: Select nearest eligible rider
        const selectedRider = eligibleRiders[0];

        console.log("Selected Rider:", selectedRider.id);
        console.log("Distance:", selectedRider.distance, "km");

        // STEP 8: Create delivery offer with 30-second expiry
        const expiresAt = new Date(Date.now() + 2 * 60 * 1000);

        const offer = await prisma.deliveryOffer.create({
            data: {
                orderId,
                riderId: selectedRider.id,
                expiresAt,
                status: "PENDING"
            }
        });

        console.log("Delivery offer created:", offer.id);
        console.log("Offer expires at:", expiresAt);
       
        // STEP 9: Schedule offer expiry check after 30 seconds
        await offerExpiryQueue.add(
            "check-offer-expiry",
            {
                offerId: offer.id,
                orderId
            },
            {
                delay: 2 * 60 * 1000,
                jobId: `expiry-${offer.id}`,
                removeOnComplete: true,
                removeOnFail: false
            }
        );

        console.log("Offer expiry check scheduled.");

        return {
            success: true,
            orderId,
            riderId: selectedRider.id,
            offerId: offer.id,
            distance: selectedRider.distance,
            expiresAt
        };
    },

    {
        connection: redis,
        concurrency: 5
    }
);

dispatchWorker.on("completed", (job, result) => {
    console.log("Dispatch job completed:", result);
});

dispatchWorker.on("failed", (job, error) => {
    console.error("Dispatch job failed:", error.message);
});

console.log("Tomato Dispatch Worker started successfully");