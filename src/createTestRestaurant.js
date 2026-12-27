import "dotenv/config";

import prisma from "./config/prisma.js";
import bcrypt from "bcryptjs";

async function createTestRestaurant() {
    try {
        // Create restaurant owner
        const owner = await prisma.user.create({
            data: {
                name: "Test Restaurant Owner",
                email: "restaurant@test.com",
                passwordHash: await bcrypt.hash("Restaurant@123", 12),
                role: "RESTAURANT"
            }
        });

        // Create restaurant profile
        const restaurant = await prisma.restaurant.create({
            data: {
                userId: owner.id,
                name: "Tomato Test Restaurant",
                address: "Mumbai, Maharashtra",
                lat: 19.0760,
                lng: 72.8777,
                isActive: true
            }
        });

        console.log("Restaurant created successfully!");
        console.log("Restaurant ID:", restaurant.id);
        console.log("Owner Email:", owner.email);

    } catch (error) {
        console.error("Error:", error);
    } finally {
        await prisma.$disconnect();
    }
}

createTestRestaurant();