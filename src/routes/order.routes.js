import express from "express";

import {
    createOrder,
    getOrder,
    updateOrderStatus
} from "../controllers/order.controller.js";

import {
    authenticateUser,
    authorizeRoles
} from "../middleware/auth.middleware.js";

const router = express.Router();

// Create order
router.post(
    "/",
    authenticateUser,
    authorizeRoles("CUSTOMER"),
    createOrder
);

// Get order
router.get(
    "/:id",
    authenticateUser,
    getOrder
);

// Update order status
router.post(
    "/:id/status",
    authenticateUser,
    authorizeRoles("CUSTOMER", "RESTAURANT", "RIDER", "ADMIN"),
    updateOrderStatus
);

export default router;