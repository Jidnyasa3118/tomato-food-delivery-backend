import { Queue } from "bullmq";
import redis from "../config/redis.js";

export const offerExpiryQueue = new Queue(
    "offer-expiry",
    {
        connection: redis
    }
);

console.log("Offer expiry queue initialized");