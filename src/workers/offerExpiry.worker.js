import "dotenv/config";
import { Worker } from "bullmq";
import redis from "../config/redis.js";
import prisma from "../config/prisma.js";
import { dispatchQueue } from "../queues/dispatch.queue.js";

const offerExpiryWorker = new Worker(
    "offer-expiry",

    async (job) => {

        const { offerId, orderId } = job.data;

        console.log("Checking offer expiry...");
        console.log("Offer ID:", offerId);

        // STEP 1: Find the delivery offer
        const offer = await prisma.deliveryOffer.findUnique({
            where: { id: offerId }
        });

        if (!offer) {
            console.log("Offer not found.");
            return;
        }

        // STEP 2: Check whether rider accepted
        if (offer.status === "ACCEPTED") {
            console.log("Rider accepted the offer.");
            return;
        }

        // STEP 3: Check whether offer is still pending
        if (offer.status === "PENDING") {

            // Mark offer as expired
            await prisma.deliveryOffer.updateMany({
                where: {
                    id: offerId,
                    status: "PENDING",
                    expiresAt: {
                        lte: new Date()
                    }
                },
                data: {
                    status: "EXPIRED"
                }
            });

            console.log("Offer expired:", offerId);
        }

        // STEP 4: Check whether order is still available
        const order = await prisma.order.findUnique({
            where: { id: orderId }
        });

        if (!order || order.status !== "READY") {
            console.log("Order is no longer available for dispatch.");
            return;
        }

        // STEP 5: Start another dispatch attempt
        await dispatchQueue.add(
            "find-nearest-rider",
            { orderId },
            {
                jobId: `dispatch-retry-${offerId}`,
                attempts: 3,
                backoff: {
                    type: "exponential",
                    delay: 2000
                },
                removeOnComplete: true
            }
        );

        console.log("New dispatch attempt scheduled.");
    },

    {
        connection: redis,
        concurrency: 5
    }
);

offerExpiryWorker.on("completed", (job) => {
    console.log("Offer expiry check completed:", job.id);
});

offerExpiryWorker.on("failed", (job, error) => {
    console.error("Offer expiry worker failed:", error.message);
});

console.log("Tomato Offer Expiry Worker started successfully");