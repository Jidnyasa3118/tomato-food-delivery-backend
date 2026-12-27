import { Queue } from "bullmq";
import redis from "../config/redis.js";

export const dispatchQueue = new Queue("rider-dispatch", {
    connection: redis
});

console.log("Rider dispatch queue initialized");