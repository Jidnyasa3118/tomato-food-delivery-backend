import prisma from "../config/prisma.js";
import { z } from "zod";
import crypto from "crypto";
import { dispatchQueue } from "../queues/dispatch.queue.js";

// Validate order request
const orderSchema = z.object({
    restaurantId: z.uuid(),

    // Customer delivery location
    deliveryLat: z.number().min(-90).max(90),
    deliveryLng: z.number().min(-180).max(180),

    items: z.array(
        z.object({
            name: z.string().min(1),
            quantity: z.number().int().positive(),
            price: z.number().positive()
        })
    ).min(1)
});

// CREATE ORDER
export const createOrder = async (req, res) => {
    try {
        const validation = orderSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid order details",
                errors: validation.error.issues
            });
        }

        const requestHash = crypto.createHash("sha256").update(JSON.stringify({ restaurantId, items })).digest("hex");

        const idempotencyKey = req.headers["idempotency-key"];

        if (!idempotencyKey) {
            return res.status(400).json({
                success: false,
                message: "Idempotency-Key header is required"
            });
        }

        const customerId = req.user.id;

        // Calculate total
        const total = items.reduce(
            (sum, item) => sum + item.price * item.quantity,
            0
        );

        // Create a consistent request hash
        const requestHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ restaurantId, deliveryLat, deliveryLng, items }))
    .digest("hex");

        const result = await prisma.$transaction(async (tx) => {

            // Check existing idempotency key
            const existingKey = await tx.idempotencyKey.findUnique({
                where: {
                    customerId_key: {
                        customerId,
                        key: idempotencyKey
                    }
                }
            });

            if (existingKey) {

                if (existingKey.requestHash !== requestHash) {
                    throw new Error("IDEMPOTENCY_CONFLICT");
                }

                if (existingKey.response) {
                    return {
                        duplicate: true,
                        response: existingKey.response
                    };
                }

                throw new Error("ORDER_REQUEST_IN_PROGRESS");
            }

            // Check restaurant
            const restaurant = await tx.restaurant.findUnique({
                where: { id: restaurantId }
            });

            if (!restaurant || !restaurant.isActive) {
                throw new Error("RESTAURANT_NOT_AVAILABLE");
            }

            // Create order
            const order = await tx.order.create({
               data: {
                    customerId,
                    restaurantId,
                    deliveryLat,
                    deliveryLng,
                    total: total.toFixed(2),

                    items: {
                        create: items.map(item => ({
                            name: item.name,
                            quantity: item.quantity,
                            price: item.price.toFixed(2)
                        }))
                    },

                    payment: {
                        create: {
                            amount: total.toFixed(2),
                            status: "PENDING"
                        }
                    }
                },

                include: {
                    items: true,
                    payment: true
                }
            });

            const response = {
                    id: order.id,
                    status: order.status,
                    total: order.total.toString(),
                    paymentStatus: order.payment.status,
                    deliveryLocation: {
                        lat: order.deliveryLat,
                        lng: order.deliveryLng
                    },
                    items: order.items
            };

            // Save idempotency record
            await tx.idempotencyKey.create({
                data: {
                    customerId,
                    key: idempotencyKey,
                    requestHash,
                    orderId: order.id,
                    response
                }
            });

            return {
                duplicate: false,
                response
            };
        });

        return res.status(result.duplicate ? 200 : 201).json({
            success: true,
            message: result.duplicate
                ? "Existing order returned"
                : "Order created successfully",
            order: result.response
        });

    } catch (error) {

        if (error.message === "IDEMPOTENCY_CONFLICT") {
            return res.status(409).json({
                success: false,
                message: "Idempotency key was already used with different order details"
            });
        }

        if (error.message === "ORDER_REQUEST_IN_PROGRESS") {
            return res.status(409).json({
                success: false,
                message: "Order request is already being processed"
            });
        }

        if (error.message === "RESTAURANT_NOT_AVAILABLE") {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found or inactive"
            });
        }

        console.error("Create order error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create order"
        });
    }
};


// GET ORDER DETAILS
export const getOrder = async (req, res) => {
    try {
        const { id } = req.params;

        const order = await prisma.order.findUnique({
            where: { id },

            include: {
                items: true,
                payment: true,
                restaurant: true
            }
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found"
            });
        }

        const isOwner = order.customerId === req.user.id;

        const isRestaurantOwner = order.restaurant.userId === req.user.id;

        if (
            !isOwner &&
            !isRestaurantOwner &&
            req.user.role !== "ADMIN"
        ) {
            return res.status(403).json({
                success: false,
                message: "You cannot access this order"
            });
        }

        return res.status(200).json({
            success: true,
            order
        });

    } catch (error) {
        console.error("Get order error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch order"
        });
    }
};


// UPDATE ORDER STATUS
export const updateOrderStatus = async (req, res) => {
    try {
        const { id } = req.params;

        const statusSchema = z.object({
            status: z.enum([
               "PLACED",
               "ACCEPTED",
               "READY",
               "PICKED_UP",
              "DELIVERED",
              "CANCELLED"
    ])
});

        const validation = statusSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid order status"
            });
        }

        const { status } = validation.data;

        const order = await prisma.order.findUnique({
    where: { id },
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
            return res.status(404).json({
                success: false,
                message: "Order not found"
            });
        }

        // Verify payment before restaurant accepts order
        if (status === "ACCEPTED") {
            const payment = await prisma.payment.findUnique({
                where: {
                    orderId: id
                }
            });

            if (!payment || payment.status !== "SUCCEEDED") {
                return res.status(400).json({
                    success: false,
                    message: "Order cannot be accepted before successful payment"
                });
            }
        }

        // Check authorization
        if (status === "ACCEPTED" || status === "READY") {

            if (
                req.user.role !== "ADMIN" &&
                (
                    req.user.role !== "RESTAURANT" ||
                    order.restaurant.userId !== req.user.id
                )
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Only the restaurant owner can perform this action"
                });
            }
        }

        if (status === "PICKED_UP" || status === "DELIVERED") {

            // We will include the rider relation in the next query below.
            if (
                req.user.role !== "ADMIN" &&
                req.user.role !== "RIDER"
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Only the assigned rider can perform this action"
                });
            }

            if (req.user.role === "RIDER") {
                const assignment = await prisma.assignment.findFirst({
                    where: {
                        orderId: id,
                        status: "ACTIVE",
                        rider: {
                            userId: req.user.id
                        }
                    }
                });

                if (!assignment) {
                    return res.status(403).json({
                        success: false,
                        message: "You are not assigned to this order"
                    });
                }
            }
        }

        if (status === "CANCELLED") {

            if (
                req.user.role === "CUSTOMER" &&
                order.customerId !== req.user.id
            ) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot cancel another customer's order"
                });
            }

            if (
                req.user.role === "RESTAURANT" &&
                order.restaurant.userId !== req.user.id
            ) {
                return res.status(403).json({
                    success: false,
                    message: "You do not own this restaurant"
                });
            }

            if (!["CUSTOMER", "RESTAURANT", "ADMIN"].includes(req.user.role)) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot cancel this order"
                });
            }
        }

        const validTransitions = {
            PLACED: ["ACCEPTED", "CANCELLED"],
            ACCEPTED: ["READY", "CANCELLED"],
            READY: ["PICKED_UP"],
            PICKED_UP: ["DELIVERED"],
            DELIVERED: [],
            CANCELLED: []
        };

        if (!validTransitions[order.status].includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot change order status from ${order.status} to ${status}`
            });
        }

        const updated = await prisma.order.updateMany({
            where: {
                id,
                status: order.status
            },
            data: { status }
        });

        if (updated.count === 0) {
            return res.status(409).json({
                success: false,
                message: "Order status changed. Please refresh and try again."
            });
        }

        // Send real-time order status update
        const io = req.app.get("io");

        io.to(`order:${id}`).emit("order:status_updated", {
            success: true,
            orderId: id,
            status,
            message: `Your order status is now ${status}`,
            updatedAt: new Date()
        });

        console.log(`Real-time status update sent for order: ${id}`);

        // Add dispatch job when order becomes READY
        if (status === "READY") {
            await dispatchQueue.add(
                "find-nearest-rider",
                {
                    orderId: id
                },
            {
                jobId: `dispatch-${id}`,
                attempts: 3,
                backoff: {
                    type: "exponential",
                    delay: 2000
                },
                removeOnComplete: true,
                removeOnFail: false
            }
        );

        console.log(`Dispatch job added for order: ${id}`);
    }

        return res.status(200).json({
            success: true,
            message: "Order status updated successfully",
            status
        });

    } catch (error) {
        console.error("Update order error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update order status"
        });
    }
};