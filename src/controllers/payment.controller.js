import prisma from "../config/prisma.js";
import { z } from "zod";
import crypto from "crypto";

// PAYMENT WEBHOOK VALIDATION
const webhookSchema = z.object({
    id: z.string().min(1),
    type: z.literal("payment.succeeded"),
    data: z.object({
        order_id: z.string().uuid(),
        amount: z.number().positive()
    })
});


// VERIFY WEBHOOK SIGNATURE
const verifySignature = (signatureHeader, rawBody) => {
    try {
        if (!signatureHeader || !rawBody) {
            return false;
        }

        const parts = Object.fromEntries(
            signatureHeader.split(",").map(part => {
                const [key, value] = part.split("=");
                return [key, value];
            })
        );

        const timestamp = parts.t;
        const receivedSignature = parts.v1;

        if (!timestamp || !receivedSignature) {
            return false;
        }

        // Reject signatures older than 5 minutes
        const currentTime = Math.floor(Date.now() / 1000);

        if (Math.abs(currentTime - Number(timestamp)) > 300) {
            return false;
        }

        const secret = process.env.PAYMENT_WEBHOOK_SECRET;

        if (!secret) {
            throw new Error("Payment webhook secret is missing");
        }

        const signedPayload = `${timestamp}.${rawBody.toString("utf8")}`;

        const expectedSignature = crypto
            .createHmac("sha256", secret)
            .update(signedPayload)
            .digest("hex");

        const receivedBuffer = Buffer.from(receivedSignature, "hex");
        const expectedBuffer = Buffer.from(expectedSignature, "hex");

        if (
            receivedBuffer.length !== expectedBuffer.length ||
            !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
        ) {
            return false;
        }

        return true;

    } catch (error) {
        console.error("Signature verification error:", error.message);
        return false;
    }
};


// HANDLE PAYMENT WEBHOOK
export const handlePaymentWebhook = async (req, res) => {
    try {

        // 1. Verify signature
        const signature = req.headers["x-signature"];

        const isValid = verifySignature(signature, req.rawBody);

        if (!isValid) {
            return res.status(401).json({
                success: false,
                message: "Invalid payment signature"
            });
        }

        // 2. Validate request body
        const validation = webhookSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid webhook payload"
            });
        }

        const { id, type, data } = validation.data;

        // 3. Find payment
        const payment = await prisma.payment.findUnique({
            where: {
                orderId: data.order_id
            }
        });

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found"
            });
        }

        // 4. Verify payment amount
        if (payment.amount.toFixed(2) !== data.amount.toFixed(2)) {
            return res.status(400).json({
                success: false,
                message: "Payment amount mismatch"
            });
        }

        // 5. Process webhook transactionally
        await prisma.$transaction(async (tx) => {

            // Save webhook event.
            // The unique eventId prevents duplicate processing.
            await tx.webhookEvent.create({
                data: {
                    eventId: id,
                    type,
                    payload: req.body,
                    processedAt: new Date()
                }
            });

            // Update payment status
            await tx.payment.update({
                where: {
                    orderId: data.order_id
                },
                data: {
                    status: "SUCCEEDED"
                }
            });

        });

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully"
        });

    } catch (error) {

        // Duplicate webhook event
        if (error.code === "P2002") {
            return res.status(200).json({
                success: true,
                message: "Webhook already processed"
            });
        }

        console.error("Payment webhook error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to process payment webhook"
        });
    }
};