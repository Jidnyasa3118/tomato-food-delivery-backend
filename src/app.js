import express from "express";
import cors from "cors";
import helmet from "helmet";

import authRoutes from "./routes/auth.routes.js";
import orderRoutes from "./routes/order.routes.js";
import riderRoutes from "./routes/rider.routes.js";
import paymentRoutes from "./routes/payment.routes.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({
    verify: (req, res, buf) => {
        req.rawBody = Buffer.from(buf);
    }
}));

app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Welcome to Tomato Food Delivery Backend",
    });
});

app.get("/health", (req, res) => {
    res.status(200).json({
        success: true,
        status: "Server is running",
    });
});

// Authentication routes
app.use("/api/auth", authRoutes);

app.use("/api/orders", orderRoutes);

app.use("/api/riders", riderRoutes);

app.use("/api/payments", paymentRoutes);

app.use("/api/riders", riderRoutes);

export default app;