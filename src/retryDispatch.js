import "dotenv/config";
import { dispatchQueue } from "./queues/dispatch.queue.js";

const orderId = "8e77fa34-65c9-4118-9686-97d3677e06a9";

const job = await dispatchQueue.add(
    "find-nearest-rider",
    { orderId },
    {
        jobId: `dispatch-retry-${Date.now()}`,
        attempts: 3,
        backoff: {
            type: "exponential",
            delay: 2000
        },
        removeOnComplete: true
    }
);

console.log("New dispatch job added:", job.id);

await dispatchQueue.close();
process.exit(0);