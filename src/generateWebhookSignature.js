import "dotenv/config";
import crypto from "crypto";

const timestamp = Math.floor(Date.now() / 1000);

// Replace with your actual order ID and amount
const payload = {
    id: "evt_test_010",
    type: "payment.succeeded",
    data: {
        order_id: "8e77fa34-65c9-4118-9686-97d3677e06a9",
        amount: 600
    }
};

// Keep this exact JSON string for the Thunder Client request
const rawBody = JSON.stringify(payload);

const signedPayload = `${timestamp}.${rawBody}`;

const signature = crypto
    .createHmac("sha256", process.env.PAYMENT_WEBHOOK_SECRET)
    .update(signedPayload)
    .digest("hex");

console.log("\n========== WEBHOOK TEST DATA ==========\n");

console.log("Timestamp:", timestamp);

console.log("\nRequest Body:");
console.log(rawBody);

console.log("\nX-Signature Header:");
console.log(`t=${timestamp},v1=${signature}`);

console.log("\n=======================================\n");