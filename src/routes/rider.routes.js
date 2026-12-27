import express from "express";

import {
    updateAvailability,
    updateRiderLocation,
    getNearbyRiders,
    getRiderOffers,
    acceptRiderOffer
} from "../controllers/rider.controller.js";

import {
    authenticateUser,
    authorizeRoles
} from "../middleware/auth.middleware.js";

const router = express.Router();

// UPDATE RIDER AVAILABILITY
router.patch(
    "/availability",
    authenticateUser,
    authorizeRoles("RIDER"),
    updateAvailability
);

// UPDATE RIDER LOCATION
router.patch(
    "/:id/location",
    authenticateUser,
    authorizeRoles("RIDER"),
    updateRiderLocation
);

// FIND NEARBY RIDERS
router.get(
    "/nearby",
    authenticateUser,
    authorizeRoles("RESTAURANT", "ADMIN"),
    getNearbyRiders
);

// GET RIDER OFFERS
router.get(
    "/:id/offers",
    authenticateUser,
    authorizeRoles("RIDER"),
    getRiderOffers
);

// ACCEPT RIDER OFFER
router.post(
    "/:id/offers/:offerId/accept",
    authenticateUser,
    authorizeRoles("RIDER"),
    acceptRiderOffer
);

export default router;