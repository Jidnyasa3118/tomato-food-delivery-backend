import prisma from "../config/prisma.js";

// TOOL 1: GET ORDER DETAILS
export const getOrderDetailsForSupport = async (orderId, user) => {
    try {
        const order = await prisma.order.findUnique({
            where: {
                id: orderId
            },
            include: {
                items: true,
                payment: true,

                restaurant: true,

                assignments: {
                    where: {
                        status: "ACTIVE"
                    },
                    include: {
                        rider: true
                    }
                },

                offers: {
                    orderBy: {
                        createdAt: "desc"
                    },
                    take: 1
                }
            }
        });

        if (!order) {
            return {
                success: false,
                message: "Order not found"
            };
        }

        // Check whether the user is authorized
        const isCustomer = order.customerId === user.id;

        const isRestaurant = order.restaurant.userId === user.id;

        const isAssignedRider = order.assignments.some(
            assignment => assignment.rider.userId === user.id
        );

        const isAdmin = user.role === "ADMIN";

        if (!isCustomer && !isRestaurant && !isAssignedRider && !isAdmin) {
            return {
                success: false,
                message: "You are not authorized to access this order"
            };
        }

        // Get active rider information
        const activeAssignment = order.assignments[0];

        let riderDetails = null;

        if (activeAssignment) {
            const rider = activeAssignment.rider;

            riderDetails = {
                riderId: rider.id,
                isOnline: rider.isOnline,
                location: {
                    lat: rider.lat,
                    lng: rider.lng
                },
                lastSeenAt: rider.lastSeenAt
            };
        }

        return {
            success: true,

            order: {
                orderId: order.id,
                status: order.status,
                total: order.total.toString(),

                createdAt: order.createdAt,
                updatedAt: order.updatedAt,

                items: order.items,

                payment: order.payment
                    ? {
                        status: order.payment.status,
                        amount: order.payment.amount.toString()
                    }
                    : null,

                restaurant: {
                    name: order.restaurant.name,
                    address: order.restaurant.address
                },

                rider: riderDetails,

                latestOfferStatus: order.offers[0]?.status || null
            }
        };

    } catch (error) {
        console.error("Order support error:", error);

        return {
            success: false,
            message: "Unable to retrieve order information"
        };
    }
};


// TOOL 2: IDENTIFY POSSIBLE DELIVERY DELAY
export const getDelayReasonForSupport = async (orderId, user) => {
    try {
        const result = await getOrderDetailsForSupport(orderId, user);

        if (!result.success) {
            return result;
        }

        const order = result.order;

        const reasons = [];

        // Check payment status
        if (order.payment?.status !== "SUCCEEDED") {
            reasons.push("Payment has not been successfully completed.");
        }

        // Check restaurant acceptance
        if (order.status === "PLACED") {
            reasons.push("The restaurant has not accepted the order yet.");
        }

        // Check food preparation
        if (order.status === "ACCEPTED") {
            reasons.push("The restaurant is preparing the order.");
        }

        // Check rider assignment
        if (order.status === "READY" && !order.rider) {
            reasons.push("The order is ready but a delivery rider has not been assigned yet.");
        }

        // Check rider availability
        if (order.rider && !order.rider.isOnline) {
            reasons.push("The assigned rider is currently offline.");
        }

        // Check rider location freshness
        if (order.rider?.lastSeenAt) {
            const lastSeen = new Date(order.rider.lastSeenAt);

            const secondsSinceUpdate =
                (Date.now() - lastSeen.getTime()) / 1000;

            if (secondsSinceUpdate > 60) {
                reasons.push("The rider's location has not been updated recently.");
            }
        }

        // Check whether the order has been picked up
        if (order.status === "PICKED_UP") {
            reasons.push("The rider has picked up the order and is delivering it.");
        }

        if (order.status === "DELIVERED") {
            reasons.push("The order has already been delivered.");
        }

        if (order.status === "CANCELLED") {
            reasons.push("The order has been cancelled.");
        }

        if (reasons.length === 0) {
            reasons.push("No specific delivery delay reason was identified from the available order information.");
        }

        return {
            success: true,
            orderId: order.orderId,
            status: order.status,
            possibleDelayReasons: reasons
        };

    } catch (error) {
        console.error("Delay analysis error:", error);

        return {
            success: false,
            message: "Unable to identify delivery delay"
        };
    }
};