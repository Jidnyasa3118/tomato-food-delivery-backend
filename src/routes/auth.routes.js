import express from "express";

import {
    registerUser,
    loginUser,
} from "../controllers/auth.controller.js";

import {
    authenticateUser,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// Register
router.post("/register", registerUser);

// Login
router.post("/login", loginUser);

// Protected profile route
router.get("/profile", authenticateUser, (req, res) => {
    res.status(200).json({
        success: true,
        message: "Authenticated successfully",
        user: req.user,
    });
});

export default router;