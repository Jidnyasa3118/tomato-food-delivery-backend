import "dotenv/config";
import prisma from "./config/prisma.js";
import bcrypt from "bcryptjs";

async function createTestRider() {
    try {
        const hashedPassword = await bcrypt.hash("Rider@123", 12);

        // Create or find rider user
        const user = await prisma.user.upsert({
            where: {
                email: "rider@test.com"
            },
            update: {},
            create: {
                name: "Test Rider",
                email: "rider@test.com",
                passwordHash: hashedPassword,
                role: "RIDER"
            }
        });

        // Create or find rider profile
        const rider = await prisma.rider.upsert({
            where: {
                userId: user.id
            },
            update: {},
            create: {
                userId: user.id,
                capacity: 2,
                isOnline: false
            }
        });

        console.log("Test Rider Created Successfully!");
        console.log("Rider User ID:", user.id);
        console.log("Rider Profile ID:", rider.id);
        console.log("Email: rider@test.com");
        console.log("Password: Rider@123");

    } catch (error) {
        console.error("Error creating rider:", error);
    } finally {
        await prisma.$disconnect();
    }
}

createTestRider();